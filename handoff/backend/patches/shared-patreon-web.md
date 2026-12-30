# Patch notes — PaidKit changes needed by the website portal

All changes are written for the OpenTune repository (`PaidKit/supabase/`). They
were produced from an audit of `main`; adapt them if `main` moved.

## 1. Temporary-key issuer after a verified purchase

In the verified Patreon purchase path (`pk-patreon-webhook` and
`reconcilePatreonLink` / any purchase confirmation job), after a membership is
verified and mapped to a paid plan:

1. Load `fulfillment_web_config` from `pk_configuration`. If `enabled` is not
   `true`, keep current behavior. Do not create a temp key.
2. Generate a random temporary key: at least 32 bytes, base64url. Never store or
   log the plaintext.
3. Digest it with `hmacDigest(PK_KEY_PEPPER, "temp:" + tempKey)`.
4. Call `pk_private.pk_fulfillment_issue_temp_key` with the digest, plan id,
   episode key (`patreon:{campaign_id}:{patreon_user_id}:{purchase_id}`), Patreon
   ids and `expires_at = now + temp_key_ttl_minutes` (default 30 minutes).
5. Deliver the return link to the buyer:

   ```
   {allowed_origin}{return_path}#temp_key={tempKey}
   ```

   For example by purchase confirmation email or the Patreon success page. Use
   the fragment so the key never passes through server logs or referrers. Never
   put the activation code in the link.

If a second key is issued for the same purchase, the database revokes the
older key. Issuance stops when the plan's `max_keys` codes are already issued.

## 2. Entitlement model decision

Today: a verified Patreon link grants a Patreon entitlement directly. The
proposed model for this flow:

- A paid purchase becomes claimable (fulfillment record + temporary key) with
  no entitlement yet for new purchases.
- `pk-fulfillment-claim` issues one plan-bound, single-use activation code per
  device slot up to the plan's `max_keys`.
- The listener redeems the code in the app. That first account binds the code
  and gets access through the Patreon source, so later webhooks keep, upgrade
  or end it.
- Existing link-granted members stay grandfathered until a migration decision
  is made. Independent admin/key grants are never touched.

Dylan must approve this model before it ships. Until then the website live flow
stays disabled because the endpoints are not deployed.

## 3. CORS

For `pk-fulfillment-claim` and `pk-fulfillment-replace`, replace
`Access-Control-Allow-Origin: *` with the configured `allowed_origins` echo
when the request `Origin` matches (plus `Vary: Origin`). Keep `OPTIONS`
preflight working. No credentials or Authorization header are sent, so do not
enable `Access-Control-Allow-Credentials`.

## 4. Redeem path

`pk_redeem_key` currently inserts a `license` entitlement. For keys with
`fulfillment_record_id` set, redemption must:

1. Validate and lock the key as today (single use, expiry, status). These keys
   have `assigned_account = NULL`, so the redeeming account becomes the owner.
2. Mark the matching `pk_fulfillment_keys` row `redeemed` with `redeemed_at`.
3. Set the `pk_fulfillment_records` row `account_id` to the redeeming account
   and `state = 'redeemed'` when no device codes remain unused or claimable.
4. Bind access to the **Patreon source** so later webhook/refresh lifecycle
   events keep, upgrade or end it (no stacked permanent license grant). A code
   must not bypass ongoing Patreon eligibility.
5. Extra device codes redeem the same way: each code activates one device for
   the same account and plan and redeems only once.
6. Never change manually issued keys, admin grants or already redeemed access.

## 5. Tests to add in OpenTune

- Verified purchase issues one temporary key; free/follow, unverified, declined,
  cancelled, unknown tier and wrong campaign issue none.
- Temp key digest stored; plaintext never stored or logged; return link uses the
  fragment and contains no activation code.
- Expired key, revoked/replaced key, random key, malformed key: refused with the
  right error code. Repeated claim works only up to `max_keys`; a plan with
  `max_keys = 1` refuses a second code.
- Concurrent claim with the same temp key never issues two codes for the same
  slot. Retry with the same idempotency key does not create extra codes.
- Replace vs redeem race: exactly one winner; old code dead if replaced; access
  kept if redeemed; the new code has the same slot and plan.
- First redeem binds the account; a second account cannot redeem the same code.
- Extra device codes each redeem once for the same plan; renewal issues no new
  code.
- RLS and role checks: anon/authenticated cannot read `pk_private` tables
  (including `pk_purchase_temp_keys`); web origin allowlist rejected if not
  listed.
