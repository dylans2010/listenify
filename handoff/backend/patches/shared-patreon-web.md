# Patch notes — PaidKit changes needed by the website portal

All changes are written for the OpenTune repository (`PaidKit/supabase/`). They
were produced from an audit of `main`; adapt them if `main` moved.

## 1. `_shared/patreon.ts`

Add a read-only verification helper used by `pk-fulfillment-claim` and
`pk-fulfillment-replace` (no entitlement writes):

```ts
export async function verifyCurrentMembership(
  client: SupabaseClient,
  link: PatreonLinkRow,
): Promise<{ status: string; evaluation: PatreonEvaluation | null; transient: boolean; error_code: string | null }>
```

Implementation: reuse the token load/refresh + `fetchPatreonIdentity` +
`evaluatePatreonMembership` logic already inside `reconcilePatreonLink`, but
**do not** call `pk_apply_patreon_entitlement` / `pk_revoke_patreon_entitlement`.
Optionally persist the fresh row into `pk_patreon_memberships` so
`pk-fulfillment-status` can show the verification time.

Also update `reconcilePatreonLink` for the approved entitlement model:

- If a `pk_fulfillment_records` row exists for the account and
  `fulfillment_web_config.enabled = true`, do not apply a Patreon entitlement
  while the record is not `redeemed`. Keep the stored verified membership and
  mapped plan only.
- Once the record is `redeemed`, keep using `pk_apply_patreon_entitlement`
  (renewal, upgrade, downgrade) and `pk_revoke_patreon_entitlement` on cancel or
  decline, exactly as today.
- Members linked before the flag was enabled stay grandfathered (current
  behavior) so no working access is removed.

## 2. Web OAuth continuation (additive; native behavior unchanged)

### `pk-patreon-link` (`action: "connect"`)

Read optional body fields:

```json
{ "client": "web", "return_origin": "https://dylans2010.github.io", "return_path": "/purchase-code/" }
```

When `client === "web"`:

1. Load `fulfillment_web_config` from `pk_configuration`.
2. Require `enabled === true` and `return_origin` in `allowed_origins`.
3. Require `return_path` to equal `return_path` from config (default
   `/purchase-code/`) and start with `/` with no `//`, scheme or query.
4. Store `{ client: "web", origin, path }` in `pk_patreon_oauth_states.metadata`
   next to the existing state hash.
5. Return `authorize_url` as today. Reject unapproved origins with
   `INVALID_REQUEST`.

The `state` value, `expires_at`, single-use consumption, rate limits and the
link rules stay unchanged. Native calls without `client` keep working.

### `pk-patreon-callback`

After consuming the state, read its `metadata`. If `client === "web"`, redirect
(302, `Cache-Control: no-store`) to:

```
{origin}{path}?patreon={connected|connected_pending|cancelled|error}&reason={sanitized_reason}
```

- Validate the stored origin/path again against the current allowlist before
  redirecting. Never trust request data for the redirect.
- Reasons are the existing short codes (`cancelled`, `state_expired`,
  `invalid_state`, `account_already_linked`, `patreon_already_linked`,
  `verification_pending`, etc.). No tokens, codes, state, membership payload or
  key data in the URL.
- Native states (no `client`) keep `listenify://patreon/complete?status=...`.

## 3. CORS

For `pk-fulfillment-status`, `pk-fulfillment-claim` and
`pk-fulfillment-replace`, replace `Access-Control-Allow-Origin: *` with the
configured `allowed_origins` echo when the request `Origin` matches (plus
`Vary: Origin`). Same for `pk-patreon-link` when `client === "web"`. Keep
`OPTIONS` preflight working.

## 4. Redeem path (requires the model decision)

`pk_redeem_key` currently inserts a `license` entitlement. For keys with
`fulfillment_record_id` set, redemption must:

1. Validate and lock the key as today (assigned account, plan, single use, expiry).
2. Mark the matching `pk_fulfillment_keys` row `redeemed` with `redeemed_at`,
   and update the `pk_fulfillment_records` row (`state = 'redeemed'` when no
   device codes remain claimable).
3. Bind access to the **Patreon source** so later webhook/refresh lifecycle
   events keep, upgrade or end it (no stacked permanent license grant). A code
   must not bypass ongoing Patreon eligibility.
4. Extra device codes redeem the same way: each one activates a device for the
   same account and plan and only redeems once.
5. Never change manually issued keys, admin grants or already redeemed access.

This is the main item Dylan must approve before implementation.

## 5. Tests to add in OpenTune

- Claim before link, link before purchase, missed webhook claim-time recovery.
- All five tiers map; free/unknown/wrong campaign/pending/declined/synthetic do
  not issue.
- Duplicate webhook, duplicate claim, concurrent claim (multi-tab), retry after
  lost HTTP response: no extra code or grant beyond the plan allowance.
- Extra device codes: a plan with max_keys > 1 issues one code per slot, each
  with max_redemptions = 1 and assigned_account set; a plan with max_keys = 1
  refuses a second code; a claim beyond max_keys returns ALREADY_ISSUED.
- Replace vs redeem race: exactly one winner; old key dead if replaced; access
  kept if redeemed; replacement rate limits.
- Wrong account claim/redeem/relink denied; account conflict not bypassable.
- Renewal without new key; upgrade/downgrade; cancel/paid-through/rejoin;
  independent admin/manual grants untouched.
- RLS and role checks: anon/authenticated cannot read `pk_private` tables
  (including the new one); web redirect rejects unapproved origins.
