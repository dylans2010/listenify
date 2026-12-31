# Purchase-code portal: backend handoff (temporary-key flow)

The Listenify website has a **/purchase-code/** portal. It does **not** use
Auth0 or a Listenify sign-in. After a Patreon purchase, the buyer opens a link
with a short-lived temporary key. The portal sends that key to the backend and
shows the activation code together with the Redeem Code steps.

This folder is the backend patch the website needs from the OpenTune / PaidKit
repository (read-only from this workspace). Nothing here has been applied to
ListenifyPro. Do not deploy without Dylan's review and approval.

Note: OpenTune now ships the versioned `pk-api/v1` API (see
`API-Docs.md`). The website does not use its `POST /me/fulfillment/claim` route
because that route needs an Auth0 user token. The portal uses the temporary-key
exchange below instead. Those temp-key claim and replace routes are still
missing from the deployed backend.

## Audited baseline (OpenTune `main` at handoff time)

- Keys live in `pk_private.pk_license_keys`. Only HMAC-SHA256 digests
  (`PK_KEY_PEPPER`) and `masked_key` are stored.
- Redemption is `pk-redeem-key` → `pk_redeem_key`. It already allows a key with
  `assigned_account = null`: the redeeming account gets the entitlement.
- Patreon purchase state is verified by `pk-patreon-webhook` and the existing
  Patreon helpers. `pk_redeem_key` currently inserts a `license` entitlement
  for any key.
- There is no temporary purchase key table, no claim/replace endpoint, and no
  purchase return link yet.

## Temporary key flow (proposed)

1. Patreon confirms a paid purchase (webhook or verification).
2. Backend creates a random temporary key (at least 32 bytes, base64url). It
   stores only `HMAC-SHA256(PK_KEY_PEPPER, "temp:" + key)` and creates or finds
   the fulfillment record and plan.
3. Backend gives the buyer the link in the purchase confirmation (email or
   purchase page; Patreon does not redirect to third-party sites by default):

   ```
   /purchase-code/#temp_key=<temporary-key>
   ```

   Resolve this path on the maintainer-approved HTTPS origin. GitHub Pages
   serves the public entry and instructions. Use the fragment (`#`) so the key
   does not reach server logs or referrers.
4. The portal reads the key, removes it from the URL at once, and posts it to
   `pk-fulfillment-claim`.
5. The function checks the key digest, expiry, rate limit and plan allowance.
   It issues one plan-bound, single-use activation code. `assigned_account`
   stays `NULL`; the first Listenify account that redeems the code in the app
   binds it.
6. The portal shows the code and the Redeem Code steps. The user may claim
   extra device codes for the same purchase up to the plan's `max_keys` while
   the temporary key is valid. Replace works per unused code.

Proposed defaults (editable, confirm before deploy): Plus 1, Pro 2, Premium 3,
Unlimited 4, One 5 codes per purchase. Keep the temporary key valid for 30
minutes and revoke older keys when a new one is issued for the same purchase.

## Website requests

All calls: `POST {SUPABASE_URL}/functions/v1/{name}`, headers `apikey:
<anon>`, `Content-Type: application/json`, `x-idempotency-key: <random>`.
No `Authorization` header is needed.

| Function | Body | Notes |
|---|---|---|
| `pk-fulfillment-claim` | `{ "temp_key": "<temporary key>" }` | Issues the next device code (primary or extra) up to `max_keys`. Plaintext code in response only. |
| `pk-fulfillment-replace` | `{ "temp_key": "<temporary key>", "confirm": "replace_unused_code", "key_id": "<opaque id>" }` | Revokes that unused code and issues a new one for the same device slot. |

Response shape (implemented in `src/lib/fulfillment.ts`):

```json
{
  "ok": true,
  "code": "LSTN-PREMIUM-XXXX-XXXX-XXXX-XXXX",
  "key_id": "uuid",
  "slot": 1,
  "max_keys": 3,
  "remaining_claims": 2,
  "masked_key": "LSTN-PREMIUM-••••-AB12",
  "plan": { "id": "premium", "name": "Listenify Premium", "price_cents": 599, "currency": "USD", "interval": "month" },
  "issued_at": "2026-12-30T12:00:00.000Z",
  "record_id": "uuid",
  "temp_key_expires_at": "2026-12-30T12:30:00.000Z"
}
```

Errors: `{ ok: false, error: { code, message } }` with codes already mapped on
the website: `INVALID_TEMP_KEY`, `TEMP_KEY_EXPIRED`, `TEMP_KEY_USED`,
`RATE_LIMITED`, `ALREADY_ISSUED`, `ALREADY_REDEEMED`, `NO_ELIGIBLE_PLAN`,
`INVALID_REQUEST`.

## Security rules

- Never store the plaintext temporary key. Store only its domain-separated HMAC
  digest. Never log it or the activation code.
- Keep the temporary key out of server logs: it travels in the URL fragment.
  The portal also accepts `?temp_key=` for compatibility and strips it at once.
- Rate limit claim and replace by IP and by temporary-key digest.
- Restrict CORS to the approved portal origin instead of `*`.
- A code redeems once. Replace refuses a code that was already redeemed.
- Activation codes stay in portal memory only. Never storage, cookies or logs.
- Require Dylan's approval for the entitlement model change: today a verified
  Patreon link grants access directly. The proposed model issues access after
  code redemption and keeps the Patreon source alive on later webhooks; existing
  link-granted members stay grandfathered.

## Patch contents in this folder

- `migrations/20261230060000_paidkit_fulfillment.sql` — additive migration:
  fulfillment records, per-device codes, `pk_purchase_temp_keys`, plan
  `max_keys` defaults, the temp-key issue RPC, atomic claim and replace RPCs,
  and notes for fulfillment-aware redemption.
- `functions/pk-fulfillment-claim/index.ts` — temporary-key claim endpoint.
- `functions/pk-fulfillment-replace/index.ts` — temporary-key replace endpoint.
- `patches/shared-patreon-web.md` — temp-key issuer in the Patreon path, CORS,
  redemption changes and the test list.

These files are written for review. They have not been compiled or run against
Deno or ListenifyPro from this workspace. The authorized OpenTune agent must
review, adapt to current `main`, test with Deno and SQL tests, and deploy with
approval.

## Rollout order (proposed, needs approval)

1. Review and approve the entitlement model and `max_keys` values.
2. Apply the additive migration and deploy the claim/replace functions.
3. Add the temporary-key issuer to the verified purchase path and send the
   return link with `#temp_key=...`.
4. Register the portal origin in `fulfillment_web_config` and set public website
   env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
5. Test with an approved test purchase: open link, see code once, redeem in
   app, claim an extra device code, replace an unused code, expired/used key.

## Rollback

Disable the temp-key issuer without deleting records. Existing key redemption
(`pk-redeem-key`) and manual admin key generation keep working. Redeemed access
is not revoked by disabling the claim path.
