# Phase 4.1 — Automated fulfillment: backend handoff (website side)

The Listenify website now has a working **/purchase-code** portal. It signs in with
Auth0 (PKCE), calls the PaidKit Edge Functions and renders every state described
in the Phase 4.1 brief. This folder is the exact backend patch the website needs
from the OpenTune / PaidKit repository (read-only from this workspace).

Nothing here has been applied to ListenifyPro. Do not deploy without Dylan's
review and approval.

## Audited baseline (OpenTune `main` at handoff time)

| Item | State found |
|---|---|
| Account auth | Auth0 ID token. `verifyAuth0User` in `_shared/server.ts` verifies JWKS, issuer and audience and uses the immutable `sub` as `account_id`. |
| CORS | `_shared/paidkit.ts` sends `Access-Control-Allow-Origin: *` and allows `authorization, apikey, content-type, x-idempotency-key, x-request-id`. Good enough for a token-bearing browser call; see hardening note. |
| Patreon link | `pk-patreon-link` supports `status`, `connect`, `refresh`, `disconnect`. `connect` returns `authorize_url` and always ends at `listenify://patreon/complete` (`pk-patreon-callback`). No web return. |
| Patreon grant | `reconcilePatreonLink` calls `pk_apply_patreon_entitlement` as soon as a linked member verifies. **Linking grants a Patreon entitlement without any key.** |
| Webhook | `pk-patreon-webhook` verifies HMAC-MD5, dedupes in `pk_patreon_webhook_events`, re-fetches the Patreon API and reconciles. Unlinked users are ignored (`unlinked_user`). |
| Keys | `pk_license_keys` stores HMAC-SHA256 digests (`PK_KEY_PEPPER`) plus `masked_key`. `pk-redeem-key` → `pk_redeem_key` RPC. `pk_user_entitlements.source` allows `license`, `admin_grant`, `promotion`, `migration` — and `patreon` after migration `20261230020000`. |
| Fulfillment | No fulfillment record, no claim/replace endpoint, no web OAuth continuation. |

### Critical contract decision needed before deploying

Today: **link + verified membership = paid access immediately.** The campaign
brief wants the account-required activation-code journey. The website is built
for this model:

1. Link + verified paid membership makes a membership **claimable** (no
   entitlement yet for new memberships).
2. `pk-fulfillment-claim` issues one account-bound, single-use activation key.
3. The user redeems the key in the app. Redemption records the Patreon source
   and activates access; later Patreon webhooks keep that same source alive
   (upgrade, downgrade, cancel, rejoin).
4. Existing link-granted members are **grandfathered** (flag
   `patreon_key_required_for_new_links` or equivalent) until a migration
   decision is made. Independent admin/key grants are never touched.

Dylan must approve this model (or a compatible one) before any backend change
ships. Until then the website live flow stays disabled because the endpoints do
not exist.

## What the website already sends

All calls: `POST {SUPABASE_URL}/functions/v1/{name}`, headers `apikey:
<anon>`, `Authorization: Bearer <Auth0 ID token>`, `Content-Type:
application/json`.

| Function | Body | Notes |
|---|---|---|
| `pk-fulfillment-status` | `{}` | Returns status (shape below). |
| `pk-fulfillment-claim` | `{}` + `x-idempotency-key` | Issues the next device code (primary or extra) up to the plan's `max_keys`. One-time plaintext code in response. |
| `pk-fulfillment-replace` | `{ "confirm": "replace_unused_code", "key_id": "<opaque id>" }` + `x-idempotency-key` | Revokes that unused code, issues a new one for the same device slot. |
| `pk-patreon-link` | `{ "action": "connect", "client": "web", "return_origin": "<origin>", "return_path": "/purchase-code/" }` | Existing function; needs the web continuation. |
| `pk-patreon-link` | `{ "action": "refresh" }` / `{ "action": "disconnect" }` | Already exists. |

`pk-fulfillment-status` response shape (implemented in
`src/lib/fulfillment.ts`):

```json
{
  "ok": true,
  "server_time": "2026-12-30T12:00:00.000Z",
  "account": { "id": "auth0|..." },
  "patreon": {
    "connected": true,
    "status": "active | not_connected | pending_verification | stale | no_membership | free_member | cancelled | declined | unknown_tier | reauthorization_required | error",
    "linked_at": "...", "last_verified_at": "...",
    "creator_url": "https://www.patreon.com/c/buy_listenify"
  },
  "membership": {
    "plan": { "id": "premium", "name": "Listenify Premium", "price_cents": 599, "currency": "USD", "interval": "month" },
    "patron_status": "active_patron", "verified_at": "..."
  },
  "fulfillment": {
    "state": "awaiting_link | awaiting_verification | eligible | issued | redeemed | ineligible | retryable_error | terminal_error | superseded",
    "record_id": "uuid|null", "can_claim": true, "can_claim_more": false, "can_replace": false,
    "max_keys": 3, "issued_count": 0, "remaining_claims": 3,
    "keys": [
      { "id": "uuid", "slot": 1, "masked_key": "LSTN-PREMIUM-••••-AB12", "state": "unused | redeemed | revoked", "issued_at": "...", "redeemed_at": null }
    ],
    "issued_at": null, "redeemed_at": null, "replaced_count": 0,
    "masked_key": null, "plan": null, "reason_code": null
  },
  "entitlements": [
    { "plan_id": "plus", "plan_name": "Listenify Plus", "source": "admin_grant", "active": true, "expires_at": null, "is_lifetime": true, "revoked_at": null }
  ]
}
```

Claim/replace success: `{ ok: true, code, key_id, slot, max_keys, masked_key, plan,
issued_at, record_id }`. The plaintext `code` is the only value never stored.
Errors: `{ ok: false, error: { code, message } }` with codes already mapped on
the website: `AUTHENTICATION_REQUIRED`, `PATREON_NOT_CONFIGURED`,
`PATREON_ALREADY_LINKED`, `NOT_LINKED`, `RATE_LIMITED`,
`MEMBERSHIP_UNVERIFIED`, `ALREADY_ISSUED`, `ALREADY_REDEEMED`,
`NO_ELIGIBLE_PLAN`, `UNKNOWN_TIER`, `ACCOUNT_CONFLICT`.

## Code and device model

- Every code is bound to the claiming Listenify account (`assigned_account`),
  bound to the plan the membership is mapped to (`plan_id`, plan token in the
  key prefix), and has `max_redemptions = 1`. One account cannot redeem
  another account's code, and one code cannot be reused.
- The plan's `metadata.fulfillment.max_keys` sets how many codes a membership
  may claim in total. `1` means only the primary code. Higher values add extra
  device codes. Proposed seed defaults in the migration: Plus 1, Pro 2,
  Premium 3, Unlimited 4, One 5. These are editable by an admin and should be
  confirmed before deploy.
- Each issued code gets a device slot (1..max_keys) recorded in
  `pk_private.pk_fulfillment_keys`. The portal lists masked codes per device and
  lets the user claim the next device code while `remaining_claims > 0`.
- Replace works per unused code (`key_id`), keeps the same slot, and never
  revokes a code that was already redeemed.
- On plan upgrade/downgrade, existing codes stay bound to the account; the
  Patreon-supported plan tier decides access. If a plan lowers `max_keys`
  below already issued codes, existing redeemed codes keep working and no new
  codes are issued until usage drops below the new limit.
- A single Patreon membership still has one fulfillment episode per campaign,
  Patreon user and account. Monthly renewals never issue new codes.

## Patch contents in this folder

- `migrations/20261230060000_paidkit_fulfillment.sql` — additive migration:
  fulfillment records, per-device code table, plan `max_keys` defaults, web
  return allowlist config, atomic claim/replace RPCs, a Patreon-bound key marker,
  and notes for fulfillment-aware redemption.
- `functions/pk-fulfillment-status/index.ts`
- `functions/pk-fulfillment-claim/index.ts`
- `functions/pk-fulfillment-replace/index.ts`
- `patches/shared-patreon-web.md` — read-only verification helper, web OAuth
  continuation in `pk-patreon-link` / `pk-patreon-callback`, CORS allowlist,
  entitlement-model change in `reconcilePatreonLink`, redemption notes and the
  test list.

These files are written for review. They have **not** been compiled or run
against Deno or ListenifyPro from this workspace. The authorized OpenTune agent
must review, adapt to current `main`, test with Deno and SQL tests, and deploy
with approval.

## Hardening notes

- Restrict CORS to the approved portal origin for the fulfillment functions
  instead of `*` (CORS is not authorization, but it narrows exposure).
- Keep plaintext keys out of logs, analytics and third-party capture on the
  portal. The website keeps a code only in memory and clears it on sign-out,
  account switch, tab hide and page unload.
- Rate limit status/claim/replace per account and IP (`pk_check_rate_limit`).
- Verify the previously exposed Patreon client credentials are retired before
  production rollout.

## Rollout order (proposed, needs approval)

1. Review and approve the entitlement model decision.
2. Apply additive migration + deploy new functions (backward compatible).
3. Register the portal origin in the allowlist config and Auth0 callback URLs;
   set public website env vars (see `.env.example` in the website root).
4. Enable the paid flag for approved test accounts only; run the real
   end-to-end acceptance with an approved test member.
5. Production activation only after explicit approval.

## Rollback

Disable the fulfillment endpoints/flag without deleting records. Existing key
redemption (`pk-redeem-key`) and manual admin key generation keep working.
Redeemed access is not revoked by disabling the claim path.
