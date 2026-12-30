-- PaidKit — temporary-key purchase fulfillment (PROPOSAL, not deployed).
-- Additive only. Requires the Phase 1–3 PaidKit migrations.
-- Review the security notes in handoff/backend/README.md first.
--
-- Flow (no Auth0 on the website):
--   1. Patreon webhook/verification confirms a paid purchase.
--   2. Backend calls pk_fulfillment_issue_temp_key with a random temporary key
--      digest and sends the buyer a link:
--        {website}/purchase-code/#temp_key={plaintext}
--      The plaintext temporary key is never stored. Only its HMAC digest is.
--   3. The website posts the temporary key to pk-fulfillment-claim. The server
--      issues one plan-bound, single-use activation code. The temporary key is
--      valid for a short time and may issue up to the plan's max_keys codes
--      (primary + extra device codes).
--   4. The first Listenify account that redeems a code in the app binds it.
--
-- Code model:
--   * Every activation code is tied to one plan and redeems exactly once.
--   * assigned_account stays NULL until redemption.
--   * pk_plans.metadata -> 'fulfillment' ->> 'max_keys' sets how many codes a
--     purchase may issue (default 1).

create table if not exists pk_private.pk_fulfillment_records (
    id uuid primary key default gen_random_uuid(),
    account_id text,
    patreon_user_id text not null,
    campaign_id text not null,
    patreon_member_id text,
    episode_key text not null unique,
    plan_id text not null references public.pk_plans(id),
    state text not null default 'eligible'
        check (state in ('eligible', 'issued', 'redeemed', 'superseded')),
    issued_count integer not null default 0 check (issued_count >= 0),
    replaced_count integer not null default 0 check (replaced_count >= 0),
    issued_at timestamptz,
    redeemed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists pk_fulfillment_account_idx
    on pk_private.pk_fulfillment_records (account_id, created_at desc);

-- One row per issued device code. Only the masked reference is stored here;
-- the key digest lives in pk_license_keys as usual.
create table if not exists pk_private.pk_fulfillment_keys (
    id uuid primary key default gen_random_uuid(),
    record_id uuid not null references pk_private.pk_fulfillment_records(id) on delete cascade,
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

-- Short-lived temporary keys handed to the buyer after purchase. Only the
-- HMAC digest is stored. A key may issue several codes (up to plan max_keys)
-- until it expires or is revoked. It is revoked when a newer key for the same
-- record is issued.
create table if not exists pk_private.pk_purchase_temp_keys (
    id uuid primary key default gen_random_uuid(),
    temp_key_digest text not null unique,
    record_id uuid not null references pk_private.pk_fulfillment_records(id) on delete cascade,
    plan_id text not null references public.pk_plans(id),
    expires_at timestamptz not null,
    revoked_at timestamptz,
    created_at timestamptz not null default now(),
    last_used_at timestamptz
);

create index if not exists pk_purchase_temp_keys_record_idx
    on pk_private.pk_purchase_temp_keys (record_id);

-- Keys issued by fulfillment are marked so redemption can bind the Patreon
-- source instead of creating a standalone license grant.
alter table pk_private.pk_license_keys
    add column if not exists fulfillment_record_id uuid
    references pk_private.pk_fulfillment_records(id) on delete set null;

-- Allowed website origins for CORS and purchase return links (managed by admin).
insert into pk_private.pk_configuration (key, value)
values (
    'fulfillment_web_config',
    jsonb_build_object(
        'enabled', false,
        'allowed_origins', '[]'::jsonb,
        'return_path', '/purchase-code/',
        'temp_key_ttl_minutes', 30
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
alter table pk_private.pk_purchase_temp_keys enable row level security;
revoke all on table pk_private.pk_fulfillment_records from public, anon, authenticated;
revoke all on table pk_private.pk_fulfillment_keys from public, anon, authenticated;
revoke all on table pk_private.pk_purchase_temp_keys from public, anon, authenticated;
grant all on table pk_private.pk_fulfillment_records to service_role;
grant all on table pk_private.pk_fulfillment_keys to service_role;
grant all on table pk_private.pk_purchase_temp_keys to service_role;

-- ---------------------------------------------------------------------------
-- Issue a temporary purchase key for a verified Patreon purchase. Called by
-- the Patreon webhook/verification path. The caller generates the random
-- plaintext temp key, passes HMAC(pepper, 'temp:' || tempKey), and delivers
-- the plaintext only in the return link. Replaces older active temp keys.
-- ---------------------------------------------------------------------------
create or replace function pk_private.pk_fulfillment_issue_temp_key(
    p_temp_key_digest text,
    p_plan_id text,
    p_episode_key text,
    p_patreon_user_id text,
    p_campaign_id text,
    p_patreon_member_id text,
    p_expires_at timestamptz,
    p_now timestamptz default now()
) returns jsonb
language plpgsql
security definer
set search_path = pk_private, public
as $$
declare
    v_plan public.pk_plans%rowtype;
    v_record pk_private.pk_fulfillment_records%rowtype;
    v_max_keys integer;
    v_temp pk_private.pk_purchase_temp_keys%rowtype;
begin
    select * into v_plan from public.pk_plans where id = p_plan_id;
    if not found or not v_plan.is_enabled then
        raise exception 'NO_ELIGIBLE_PLAN' using errcode = 'P0011';
    end if;
    v_max_keys := least(10, greatest(1,
        coalesce((v_plan.metadata #>> '{fulfillment,max_keys}')::integer, 1)));

    select * into v_record
    from pk_private.pk_fulfillment_records
    where episode_key = p_episode_key
    for update;

    if found then
        if v_record.issued_count >= v_max_keys then
            raise exception 'ALREADY_ISSUED' using errcode = 'P0014';
        end if;
        update pk_private.pk_fulfillment_records
        set updated_at = p_now
        where id = v_record.id;
    else
        insert into pk_private.pk_fulfillment_records
            (patreon_user_id, campaign_id, patreon_member_id, episode_key, plan_id, state)
        values
            (p_patreon_user_id, p_campaign_id, p_patreon_member_id, p_episode_key, p_plan_id, 'eligible')
        returning * into v_record;
    end if;

    update pk_private.pk_purchase_temp_keys
    set revoked_at = p_now
    where record_id = v_record.id and revoked_at is null;

    insert into pk_private.pk_purchase_temp_keys
        (temp_key_digest, record_id, plan_id, expires_at, created_at)
    values
        (p_temp_key_digest, v_record.id, p_plan_id, p_expires_at, p_now)
    returning * into v_temp;

    return jsonb_build_object(
        'ok', true,
        'record_id', v_record.id,
        'temp_key_expires_at', v_temp.expires_at
    );
end;
$$;

revoke all on function pk_private.pk_fulfillment_issue_temp_key(text, text, text, text, text, text, timestamptz, timestamptz)
    from public, anon, authenticated;
grant execute on function pk_private.pk_fulfillment_issue_temp_key(text, text, text, text, text, text, timestamptz, timestamptz)
    to service_role;

-- ---------------------------------------------------------------------------
-- Atomic claim from a temporary purchase key: issue the next plan-bound,
-- single-use activation code. assigned_account stays NULL; the first account
-- that redeems the code binds it.
-- ---------------------------------------------------------------------------
create or replace function pk_private.pk_fulfillment_temp_claim(
    p_temp_key_digest text,
    p_key_digest text,
    p_masked_key text,
    p_now timestamptz default now()
) returns jsonb
language plpgsql
security definer
set search_path = pk_private, public
as $$
declare
    v_temp pk_private.pk_purchase_temp_keys%rowtype;
    v_record pk_private.pk_fulfillment_records%rowtype;
    v_plan public.pk_plans%rowtype;
    v_key pk_private.pk_license_keys%rowtype;
    v_fkey pk_private.pk_fulfillment_keys%rowtype;
    v_max_keys integer;
    v_slot integer;
    v_issued integer;
begin
    select * into v_temp
    from pk_private.pk_purchase_temp_keys
    where temp_key_digest = p_temp_key_digest
    for update;
    if not found then
        raise exception 'INVALID_TEMP_KEY' using errcode = 'P0020';
    end if;
    if v_temp.revoked_at is not null then
        raise exception 'TEMP_KEY_USED' using errcode = 'P0021';
    end if;
    if v_temp.expires_at <= p_now then
        raise exception 'TEMP_KEY_EXPIRED' using errcode = 'P0022';
    end if;

    select * into v_record
    from pk_private.pk_fulfillment_records
    where id = v_temp.record_id
    for update;
    if not found then
        raise exception 'NO_ELIGIBLE_PLAN' using errcode = 'P0011';
    end if;

    select * into v_plan from public.pk_plans where id = v_record.plan_id;
    if not found or not v_plan.is_enabled then
        raise exception 'NO_ELIGIBLE_PLAN' using errcode = 'P0011';
    end if;
    v_max_keys := least(10, greatest(1,
        coalesce((v_plan.metadata #>> '{fulfillment,max_keys}')::integer, 1)));

    select min(s) into v_slot
    from generate_series(1, v_max_keys) as s
    where not exists (
        select 1 from pk_private.pk_fulfillment_keys k
        where k.record_id = v_record.id and k.slot = s
    );
    if v_slot is null then
        raise exception 'ALREADY_ISSUED' using errcode = 'P0014';
    end if;

    insert into pk_private.pk_license_keys
        (key_digest, masked_key, plan_id, assigned_account, max_redemptions,
         duration_days, is_lifetime, creation_source, metadata, fulfillment_record_id)
    values
        (p_key_digest, p_masked_key, v_record.plan_id, null, 1,
         coalesce(v_plan.duration_days, 30), false, 'patreon_fulfillment',
         jsonb_build_object(
             'fulfillment_record_id', v_record.id::text,
             'slot', v_slot,
             'max_keys', v_max_keys
         ),
         v_record.id)
    returning * into v_key;

    insert into pk_private.pk_fulfillment_keys
        (record_id, plan_id, slot, license_key_id, masked_key, state, issued_at)
    values
        (v_record.id, v_record.plan_id, v_slot, v_key.id, p_masked_key, 'unused', p_now)
    returning * into v_fkey;

    update pk_private.pk_fulfillment_records
    set issued_count = issued_count + 1,
        issued_at = coalesce(issued_at, p_now),
        state = 'issued',
        updated_at = p_now
    where id = v_record.id
    returning issued_count into v_issued;

    update pk_private.pk_purchase_temp_keys
    set last_used_at = p_now
    where id = v_temp.id;

    return jsonb_build_object(
        'ok', true,
        'record_id', v_record.id,
        'key_id', v_fkey.id,
        'slot', v_slot,
        'max_keys', v_max_keys,
        'remaining_claims', greatest(0, v_max_keys - v_issued),
        'masked_key', p_masked_key,
        'issued_at', p_now,
        'temp_key_expires_at', v_temp.expires_at,
        'plan', jsonb_build_object(
            'id', v_plan.id, 'name', v_plan.name,
            'price_cents', (v_plan.metadata #>> '{pricing,monthly_usd_cents}')::bigint,
            'currency', coalesce(v_plan.metadata ->> 'currency', 'USD'),
            'interval', 'month'
        )
    );
end;
$$;

revoke all on function pk_private.pk_fulfillment_temp_claim(text, text, text, timestamptz)
    from public, anon, authenticated;
grant execute on function pk_private.pk_fulfillment_temp_claim(text, text, text, timestamptz)
    to service_role;

-- ---------------------------------------------------------------------------
-- Atomic replace: revoke ONE unused code (by opaque key id) and issue a new
-- code for the same slot and plan. A redeemed code is never touched.
-- ---------------------------------------------------------------------------
create or replace function pk_private.pk_fulfillment_temp_replace(
    p_temp_key_digest text,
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
    v_temp pk_private.pk_purchase_temp_keys%rowtype;
    v_fkey pk_private.pk_fulfillment_keys%rowtype;
    v_record pk_private.pk_fulfillment_records%rowtype;
    v_old pk_private.pk_license_keys%rowtype;
    v_key pk_private.pk_license_keys%rowtype;
    v_plan public.pk_plans%rowtype;
    v_max_keys integer;
begin
    select * into v_temp
    from pk_private.pk_purchase_temp_keys
    where temp_key_digest = p_temp_key_digest
    for update;
    if not found then
        raise exception 'INVALID_TEMP_KEY' using errcode = 'P0020';
    end if;
    if v_temp.revoked_at is not null then
        raise exception 'TEMP_KEY_USED' using errcode = 'P0021';
    end if;
    if v_temp.expires_at <= p_now then
        raise exception 'TEMP_KEY_EXPIRED' using errcode = 'P0022';
    end if;

    select * into v_record
    from pk_private.pk_fulfillment_records
    where id = v_temp.record_id
    for update;
    if not found then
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
        (p_key_digest, p_masked_key, v_fkey.plan_id, null, 1,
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

    update pk_private.pk_purchase_temp_keys
    set last_used_at = p_now
    where id = v_temp.id;

    return jsonb_build_object(
        'ok', true,
        'record_id', v_record.id,
        'key_id', v_fkey.id,
        'slot', v_fkey.slot,
        'max_keys', v_max_keys,
        'remaining_claims', greatest(0, v_max_keys - v_record.issued_count),
        'masked_key', p_masked_key,
        'issued_at', p_now,
        'temp_key_expires_at', v_temp.expires_at,
        'plan', jsonb_build_object(
            'id', v_plan.id, 'name', v_plan.name,
            'price_cents', (v_plan.metadata #>> '{pricing,monthly_usd_cents}')::bigint,
            'currency', coalesce(v_plan.metadata ->> 'currency', 'USD'),
            'interval', 'month'
        )
    );
end;
$$;

revoke all on function pk_private.pk_fulfillment_temp_replace(text, uuid, text, text, timestamptz)
    from public, anon, authenticated;
grant execute on function pk_private.pk_fulfillment_temp_replace(text, uuid, text, text, timestamptz)
    to service_role;

-- NOTE: redemption of a Patreon-bound key is a change to pk_redeem_key that
-- the OpenTune agent must design and test:
--   * keep the first-redeem bind: assigned_account is NULL, so the redeeming
--     account becomes the owner (record it on the fulfillment record).
--   * mark the matching pk_fulfillment_keys row redeemed with redeemed_at.
--   * set the fulfillment record account_id and, when all codes are redeemed,
--     state = 'redeemed'.
--   * bind access to the Patreon source so later membership changes apply.
