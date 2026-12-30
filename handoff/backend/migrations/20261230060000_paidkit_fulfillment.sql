-- PaidKit — Phase 4.1 automated purchase-code fulfillment (PROPOSAL, not deployed).
-- Additive only. Requires the Phase 1–3 PaidKit migrations.
-- Review the entitlement model decision in handoff/backend/README.md first.
--
-- Code model:
--   * Every code is tied to one Listenify account (assigned_account) and one
--     plan (plan_id), and redeems exactly once (max_redemptions = 1).
--   * A plan allows a number of codes per membership:
--       pk_plans.metadata -> 'fulfillment' ->> 'max_keys' (default 1)
--     1 = only the primary code. Higher values add extra device codes.
--   * Each issued code has one slot (device number) in pk_fulfillment_keys.

create table if not exists pk_private.pk_fulfillment_records (
    id uuid primary key default gen_random_uuid(),
    account_id text not null,
    patreon_user_id text not null,
    campaign_id text not null,
    patreon_member_id text,
    episode_key text not null,
    plan_id text not null references public.pk_plans(id),
    state text not null default 'eligible'
        check (state in (
            'awaiting_link', 'awaiting_verification', 'eligible', 'issued', 'redeemed',
            'ineligible', 'retryable_error', 'terminal_error', 'superseded'
        )),
    issued_count integer not null default 0 check (issued_count >= 0),
    replaced_count integer not null default 0 check (replaced_count >= 0),
    issued_at timestamptz,
    redeemed_at timestamptz,
    reason_code text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (episode_key)
);

create index if not exists pk_fulfillment_account_idx
    on pk_private.pk_fulfillment_records (account_id, created_at desc);

-- One row per issued device code. Only the masked reference is stored here;
-- the key digest lives in pk_license_keys as usual.
create table if not exists pk_private.pk_fulfillment_keys (
    id uuid primary key default gen_random_uuid(),
    record_id uuid not null references pk_private.pk_fulfillment_records(id) on delete cascade,
    account_id text not null,
    plan_id text not null references public.pk_plans(id),
    slot integer not null check (slot between 1 and 10),
    license_key_id uuid not null references pk_private.pk_license_keys(id),
    masked_key text not null,
    state text not null default 'unused'
        check (state in ('unused', 'redeemed', 'revoked')),
    issued_at timestamptz not null default now(),
    redeemed_at timestamptz,
    replaced_count integer not null default 0 check (replaced_count >= 0),
    updated_at timestamptz not null default now(),
    unique (record_id, slot)
);

create index if not exists pk_fulfillment_keys_record_idx
    on pk_private.pk_fulfillment_keys (record_id);
create index if not exists pk_fulfillment_keys_license_idx
    on pk_private.pk_fulfillment_keys (license_key_id);

-- Keys issued by fulfillment are marked so redemption can bind the Patreon
-- source instead of creating a standalone license grant.
alter table pk_private.pk_license_keys
    add column if not exists fulfillment_record_id uuid
    references pk_private.pk_fulfillment_records(id) on delete set null;

-- Allowed web continuation origins for Patreon OAuth (managed by an admin).
insert into pk_private.pk_configuration (key, value)
values (
    'fulfillment_web_config',
    jsonb_build_object(
        'enabled', false,
        'allowed_origins', '[]'::jsonb,
        'return_path', '/purchase-code/'
    )
)
on conflict (key) do nothing;

-- Proposed per-plan code allowances. Additive: existing metadata is kept and
-- an admin can change these values at any time. Adjust before deploy.
update public.pk_plans p
set metadata = jsonb_set(
        p.metadata,
        '{fulfillment}',
        coalesce(p.metadata -> 'fulfillment', '{}'::jsonb) ||
            jsonb_build_object('max_keys', (case p.id
                when 'free' then 1
                when 'plus' then 1
                when 'pro' then 2
                when 'premium' then 3
                when 'unlimited' then 4
                when 'one' then 5
                else 1 end)),
        true
    ),
    updated_at = now()
where p.id in ('free', 'plus', 'pro', 'premium', 'unlimited', 'one')
  and (p.metadata #>> '{fulfillment,max_keys}') is null;

alter table pk_private.pk_fulfillment_records enable row level security;
alter table pk_private.pk_fulfillment_keys enable row level security;
revoke all on table pk_private.pk_fulfillment_records from public, anon, authenticated;
revoke all on table pk_private.pk_fulfillment_keys from public, anon, authenticated;
grant all on table pk_private.pk_fulfillment_records to service_role;
grant all on table pk_private.pk_fulfillment_keys to service_role;

-- ---------------------------------------------------------------------------
-- Atomic claim: issue the next account-bound, plan-bound, single-use code.
-- The plan's own metadata decides how many codes are allowed. The caller has
-- already verified the Patreon membership and passes the verified plan id.
-- ---------------------------------------------------------------------------
create or replace function pk_private.pk_fulfillment_claim(
    p_account_id text,
    p_plan_id text,
    p_episode_key text,
    p_patreon_user_id text,
    p_campaign_id text,
    p_patreon_member_id text,
    p_key_digest text,
    p_masked_key text,
    p_now timestamptz default now()
) returns jsonb
language plpgsql
security definer
set search_path = pk_private, public
as $$
declare
    v_record pk_private.pk_fulfillment_records%rowtype;
    v_key pk_private.pk_license_keys%rowtype;
    v_plan public.pk_plans%rowtype;
    v_fulfillment_key pk_private.pk_fulfillment_keys%rowtype;
    v_max_keys integer;
    v_slot integer;
    v_has_redeemed boolean;
begin
    p_account_id := btrim(coalesce(p_account_id, ''));
    if p_account_id = '' then
        raise exception 'AUTHENTICATION_REQUIRED' using errcode = 'P0001';
    end if;

    select * into v_plan from public.pk_plans where id = p_plan_id;
    if not found or not v_plan.is_enabled then
        raise exception 'NO_ELIGIBLE_PLAN' using errcode = 'P0011';
    end if;

    -- Plan allowance: 1 primary code, or more when the plan includes extra
    -- device codes. Clamp to a safe range.
    v_max_keys := least(10, greatest(1,
        coalesce((v_plan.metadata #>> '{fulfillment,max_keys}')::integer, 1)));

    select * into v_record
    from pk_private.pk_fulfillment_records
    where episode_key = p_episode_key
    for update;

    if found then
        if v_record.account_id <> p_account_id then
            raise exception 'ACCOUNT_CONFLICT' using errcode = 'P0012';
        end if;
        if v_record.plan_id <> p_plan_id then
            raise exception 'NO_ELIGIBLE_PLAN' using errcode = 'P0011';
        end if;
        if v_record.issued_count >= v_max_keys then
            raise exception 'ALREADY_ISSUED' using errcode = 'P0014';
        end if;
        update pk_private.pk_fulfillment_records
        set updated_at = p_now
        where id = v_record.id;
    else
        insert into pk_private.pk_fulfillment_records
            (account_id, patreon_user_id, campaign_id, patreon_member_id, episode_key, plan_id, state)
        values
            (p_account_id, p_patreon_user_id, p_campaign_id, p_patreon_member_id, p_episode_key, p_plan_id, 'eligible')
        returning * into v_record;
    end if;

    -- Next free device slot (1..max_keys).
    select min(s) into v_slot
    from generate_series(1, v_max_keys) as s
    where not exists (
        select 1 from pk_private.pk_fulfillment_keys k
        where k.record_id = v_record.id and k.slot = s
    );
    if v_slot is null then
        raise exception 'ALREADY_ISSUED' using errcode = 'P0014';
    end if;

    -- One code per slot, bound to this account, bound to this plan, one redeem.
    insert into pk_private.pk_license_keys
        (key_digest, masked_key, plan_id, assigned_account, max_redemptions,
         duration_days, is_lifetime, creation_source, metadata, fulfillment_record_id)
    values
        (p_key_digest, p_masked_key, p_plan_id, p_account_id, 1,
         coalesce(v_plan.duration_days, 30), false, 'patreon_fulfillment',
         jsonb_build_object(
             'fulfillment_record_id', v_record.id::text,
             'slot', v_slot,
             'max_keys', v_max_keys
         ),
         v_record.id)
    returning * into v_key;

    insert into pk_private.pk_fulfillment_keys
        (record_id, account_id, plan_id, slot, license_key_id, masked_key, state, issued_at)
    values
        (v_record.id, p_account_id, p_plan_id, v_slot, v_key.id, p_masked_key, 'unused', p_now)
    returning * into v_fulfillment_key;

    select exists (
        select 1 from pk_private.pk_fulfillment_keys
        where record_id = v_record.id and state = 'redeemed'
    ) into v_has_redeemed;

    update pk_private.pk_fulfillment_records
    set issued_count = issued_count + 1,
        issued_at = coalesce(issued_at, p_now),
        state = case when v_has_redeemed then 'redeemed' else 'issued' end,
        reason_code = null,
        updated_at = p_now
    where id = v_record.id;

    return jsonb_build_object(
        'ok', true,
        'record_id', v_record.id,
        'key_id', v_fulfillment_key.id,
        'slot', v_slot,
        'max_keys', v_max_keys,
        'masked_key', p_masked_key,
        'issued_at', p_now,
        'plan', jsonb_build_object(
            'id', v_plan.id, 'name', v_plan.name,
            'price_cents', (v_plan.metadata #>> '{pricing,monthly_usd_cents}')::bigint,
            'currency', coalesce(v_plan.metadata ->> 'currency', 'USD'),
            'interval', 'month'
        )
    );
end;
$$;

revoke all on function pk_private.pk_fulfillment_claim(text, text, text, text, text, text, text, text, timestamptz)
    from public, anon, authenticated;
grant execute on function pk_private.pk_fulfillment_claim(text, text, text, text, text, text, text, text, timestamptz)
    to service_role;

-- ---------------------------------------------------------------------------
-- Atomic replace: revoke ONE unused code (by opaque fulfillment key id) and
-- issue a new code for the same slot, account and plan. A redeemed code is
-- never touched.
-- ---------------------------------------------------------------------------
create or replace function pk_private.pk_fulfillment_replace(
    p_account_id text,
    p_episode_key text,
    p_key_id uuid,
    p_key_digest text,
    p_masked_key text,
    p_now timestamptz default now()
) returns jsonb
language plpgsql
security definer
set search_path = pk_private, public
as $$
declare
    v_record pk_private.pk_fulfillment_records%rowtype;
    v_fkey pk_private.pk_fulfillment_keys%rowtype;
    v_old pk_private.pk_license_keys%rowtype;
    v_key pk_private.pk_license_keys%rowtype;
    v_plan public.pk_plans%rowtype;
    v_max_keys integer;
begin
    p_account_id := btrim(coalesce(p_account_id, ''));
    if p_account_id = '' then
        raise exception 'AUTHENTICATION_REQUIRED' using errcode = 'P0001';
    end if;

    select * into v_record
    from pk_private.pk_fulfillment_records
    where episode_key = p_episode_key
    for update;
    if not found or v_record.account_id <> p_account_id then
        raise exception 'NO_ELIGIBLE_PLAN' using errcode = 'P0011';
    end if;

    select * into v_fkey
    from pk_private.pk_fulfillment_keys
    where id = p_key_id and record_id = v_record.id
    for update;
    if not found then
        raise exception 'NO_ELIGIBLE_PLAN' using errcode = 'P0011';
    end if;
    if v_fkey.state = 'redeemed' then
        raise exception 'ALREADY_REDEEMED' using errcode = 'P0013';
    end if;
    if v_fkey.state <> 'unused' then
        raise exception 'NO_ELIGIBLE_PLAN' using errcode = 'P0011';
    end if;

    select * into v_old from pk_private.pk_license_keys where id = v_fkey.license_key_id for update;
    if found and v_old.redemption_count > 0 then
        -- A redemption won the race: replacing must not revoke access.
        raise exception 'ALREADY_REDEEMED' using errcode = 'P0013';
    end if;
    if found then
        update pk_private.pk_license_keys
        set status = 'revoked', revoked_at = p_now, revocation_reason = 'replaced_by_fulfillment'
        where id = v_old.id;
    end if;

    select * into v_plan from public.pk_plans where id = v_fkey.plan_id;
    v_max_keys := least(10, greatest(1,
        coalesce((v_plan.metadata #>> '{fulfillment,max_keys}')::integer, 1)));

    insert into pk_private.pk_license_keys
        (key_digest, masked_key, plan_id, assigned_account, max_redemptions,
         duration_days, is_lifetime, creation_source, metadata, fulfillment_record_id)
    values
        (p_key_digest, p_masked_key, v_fkey.plan_id, p_account_id, 1,
         coalesce(v_plan.duration_days, 30), false, 'patreon_fulfillment',
         jsonb_build_object(
             'fulfillment_record_id', v_record.id::text,
             'slot', v_fkey.slot,
             'max_keys', v_max_keys
         ),
         v_record.id)
    returning * into v_key;

    update pk_private.pk_fulfillment_keys
    set license_key_id = v_key.id,
        masked_key = p_masked_key,
        issued_at = p_now,
        replaced_count = replaced_count + 1,
        updated_at = p_now
    where id = v_fkey.id;

    update pk_private.pk_fulfillment_records
    set replaced_count = replaced_count + 1,
        updated_at = p_now
    where id = v_record.id;

    return jsonb_build_object(
        'ok', true,
        'record_id', v_record.id,
        'key_id', v_fkey.id,
        'slot', v_fkey.slot,
        'max_keys', v_max_keys,
        'masked_key', p_masked_key,
        'issued_at', p_now,
        'plan', jsonb_build_object(
            'id', v_plan.id, 'name', v_plan.name,
            'price_cents', (v_plan.metadata #>> '{pricing,monthly_usd_cents}')::bigint,
            'currency', coalesce(v_plan.metadata ->> 'currency', 'USD'),
            'interval', 'month'
        )
    );
end;
$$;

revoke all on function pk_private.pk_fulfillment_replace(text, text, uuid, text, text, timestamptz)
    from public, anon, authenticated;
grant execute on function pk_private.pk_fulfillment_replace(text, text, uuid, text, text, timestamptz)
    to service_role;

-- NOTE: redemption of a Patreon-bound key (source-aware activation, marking
-- the pk_fulfillment_keys row redeemed and applying the Patreon entitlement
-- source) is a change to pk_redeem_key that the OpenTune agent must design
-- and test together with the entitlement-model decision.
