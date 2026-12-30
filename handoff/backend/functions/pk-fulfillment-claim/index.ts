// PROPOSAL — Phase 4.1 claim endpoint (primary + extra device codes).
// Review before deploying. Re-verifies the linked Patreon membership with the
// Patreon API (read-only, no entitlement side effect), then issues the next
// account-bound, plan-bound, single-use activation key atomically. The plan's
// metadata decides how many codes are allowed. Plaintext is returned once.
import { preflight, json, errorResponse, formatKey, maskKey, hmacDigest } from "../_shared/paidkit.ts";
import {
  serviceClient, verifyAuth0User, rateLimit, clientIp, methodNotAllowed, readJson,
} from "../_shared/server.ts";
import { getPatreonConfig, getPatreonLinkByAccount } from "../_shared/patreon.ts";
import type { PatreonEvaluation } from "../_shared/patreon_pure.ts";

// Required new read-only helper in _shared/patreon.ts (see patches/shared-patreon-web.md):
//   export async function verifyCurrentMembership(client, link): Promise<{
//     status: string; evaluation: PatreonEvaluation | null;
//     transient: boolean; error_code: string | null;
//   }>
// It refreshes the token if needed, calls fetchPatreonIdentity and evaluates
// tiers against the configured campaign. It MUST NOT apply or revoke entitlements.
import { verifyCurrentMembership } from "../_shared/patreon.ts";

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return methodNotAllowed();
  try {
    const user = await verifyAuth0User(req);
    if (user instanceof Response) return user;

    const pepper = Deno.env.get("PK_KEY_PEPPER");
    if (!pepper) return errorResponse("TEMPORARILY_UNAVAILABLE", "Paid Plans are temporarily unavailable.", 503);

    const client = serviceClient();
    const ok = await rateLimit(client, "fulfillment:claim:account", user.accountId, 10, 900) &&
      await rateLimit(client, "fulfillment:claim:ip", clientIp(req), 30, 900);
    if (!ok) return errorResponse("RATE_LIMITED", "Too many attempts. Wait a few minutes and try again.", 429);

    void (await readJson(req));
    const idempotencyKey = (req.headers.get("x-idempotency-key") ?? "").trim().slice(0, 128);
    if (idempotencyKey.length < 8) {
      return errorResponse("INVALID_REQUEST", "A valid idempotency key is required.", 400);
    }

    const link = await getPatreonLinkByAccount(client, user.accountId);
    if (!link) return errorResponse("NOT_LINKED", "Connect your Patreon account first.", 409);

    const config = await getPatreonConfig(client);
    if (!config.campaign_id) {
      return errorResponse("PATREON_NOT_CONFIGURED", "Patreon is not configured on this server.", 503);
    }

    // Claim-time authoritative check. Never issue from stored or webhook data alone.
    const verify = await verifyCurrentMembership(client, link);
    if (verify.error_code === "reauthorization_required") {
      return errorResponse("PATREON_REAUTH_REQUIRED", "Reconnect Patreon to check your membership.", 409);
    }
    if (verify.transient || verify.status === "error") {
      return errorResponse("TEMPORARILY_UNAVAILABLE", "Patreon is temporarily unavailable. Try again shortly.", 503);
    }
    const evaluation: PatreonEvaluation | null = verify.evaluation;
    if (!evaluation || evaluation.status !== "verified" || !evaluation.planId) {
      const status = evaluation?.status ?? "pending";
      if (status === "unknown_tier") return errorResponse("UNKNOWN_TIER", "This Patreon tier is not mapped to a Listenify plan.", 409);
      if (status === "declined") return errorResponse("MEMBERSHIP_DECLINED", "Patreon reported a payment problem.", 409);
      return errorResponse("MEMBERSHIP_UNVERIFIED", "No active paid membership was verified for this Patreon account.", 409);
    }

    // The database reads the plan's own allowance (metadata.fulfillment.max_keys)
    // and refuses when every device code is already issued.
    const member = evaluation.member;
    const episodeKey = `patreon:${link.campaign_id}:${link.patreon_user_id}:${user.accountId}`;
    const keyFormat = await client.schema("pk_private").from("pk_configuration")
      .select("value").eq("key", "key_format_defaults").maybeSingle();
    const defaults = (keyFormat?.value ?? {}) as Record<string, unknown>;
    const format = {
      prefix: typeof defaults.prefix === "string" ? defaults.prefix : "LSTN",
      segmentLength: Number(defaults.segment_length ?? 4),
      segmentCount: Number(defaults.segment_count ?? 4),
      charset: typeof defaults.charset === "string" ? defaults.charset : "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
      minEntropyBits: 80,
    };
    const code = formatKey(format, evaluation.planId);
    const digest = await hmacDigest(pepper, code);

    const { data, error } = await client.schema("pk_private").rpc("pk_fulfillment_claim", {
      p_account_id: user.accountId,
      p_plan_id: evaluation.planId,
      p_episode_key: episodeKey,
      p_patreon_user_id: link.patreon_user_id,
      p_campaign_id: link.campaign_id,
      p_patreon_member_id: member?.memberId ?? null,
      p_key_digest: digest,
      p_masked_key: maskKey(code),
      p_now: new Date().toISOString(),
    });
    if (error) {
      const message = String(error.message ?? "");
      if (message.includes("ALREADY_ISSUED")) return errorResponse("ALREADY_ISSUED", "All device codes for this plan were already issued.", 409);
      if (message.includes("ALREADY_REDEEMED")) return errorResponse("ALREADY_REDEEMED", "This membership is already active.", 409);
      if (message.includes("ACCOUNT_CONFLICT")) return errorResponse("ACCOUNT_CONFLICT", "This membership belongs to another account.", 409);
      if (message.includes("NO_ELIGIBLE_PLAN")) return errorResponse("NO_ELIGIBLE_PLAN", "This plan is not available.", 409);
      return errorResponse("TEMPORARILY_UNAVAILABLE", "Could not create your code. Try again.", 503);
    }

    const result = data as Record<string, unknown>;
    return json({
      ok: true,
      code,
      key_id: result.key_id,
      slot: result.slot,
      max_keys: result.max_keys,
      masked_key: result.masked_key,
      plan: result.plan,
      issued_at: result.issued_at,
      record_id: result.record_id,
    }, 201);
  } catch {
    return errorResponse("TEMPORARILY_UNAVAILABLE", "Could not create your code. Try again.", 503);
  }
});
