// PROPOSAL — Phase 4.1 replace endpoint (one unused device code).
// Review before deploying. Replaces the unused code referenced by key_id with
// a new code for the same device slot, account and plan. A redeemed code is
// never revoked. Rate limited; requires explicit confirmation.
import { preflight, json, errorResponse, formatKey, maskKey, hmacDigest } from "../_shared/paidkit.ts";
import {
  serviceClient, verifyAuth0User, rateLimit, clientIp, methodNotAllowed, readJson,
} from "../_shared/server.ts";
import { getPatreonLinkByAccount } from "../_shared/patreon.ts";
import type { PatreonEvaluation } from "../_shared/patreon_pure.ts";

// Read-only verification helper, see patches/shared-patreon-web.md.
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
    const ok = await rateLimit(client, "fulfillment:replace:account", user.accountId, 6, 3600) &&
      await rateLimit(client, "fulfillment:replace:ip", clientIp(req), 15, 3600);
    if (!ok) return errorResponse("RATE_LIMITED", "Too many replacements. Wait and try again later.", 429);

    const body = await readJson(req);
    if (body.confirm !== "replace_unused_code") {
      return errorResponse("INVALID_REQUEST", "Replacement must be confirmed.", 400);
    }
    const keyId = typeof body.key_id === "string" ? body.key_id.trim() : "";
    if (!/^[0-9a-f-]{36}$/i.test(keyId)) {
      return errorResponse("INVALID_REQUEST", "A code reference is required.", 400);
    }
    const idempotencyKey = (req.headers.get("x-idempotency-key") ?? "").trim().slice(0, 128);
    if (idempotencyKey.length < 8) {
      return errorResponse("INVALID_REQUEST", "A valid idempotency key is required.", 400);
    }

    const link = await getPatreonLinkByAccount(client, user.accountId);
    if (!link) return errorResponse("NO_ELIGIBLE_PLAN", "There is no code to replace.", 409);

    // Re-verify membership before issuing a replacement.
    const verify = await verifyCurrentMembership(client, link);
    if (verify.transient || verify.status === "error") {
      return errorResponse("TEMPORARILY_UNAVAILABLE", "Patreon is temporarily unavailable. Try again shortly.", 503);
    }
    const evaluation = verify.evaluation as PatreonEvaluation | null;
    if (!evaluation || evaluation.status !== "verified" || !evaluation.planId) {
      return errorResponse("MEMBERSHIP_UNVERIFIED", "No active paid membership is verified right now.", 409);
    }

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

    const { data, error } = await client.schema("pk_private").rpc("pk_fulfillment_replace", {
      p_account_id: user.accountId,
      p_episode_key: episodeKey,
      p_key_id: keyId,
      p_key_digest: digest,
      p_masked_key: maskKey(code),
      p_now: new Date().toISOString(),
    });
    if (error) {
      const message = String(error.message ?? "");
      if (message.includes("ALREADY_REDEEMED")) return errorResponse("ALREADY_REDEEMED", "An active code cannot be replaced.", 409);
      if (message.includes("NO_ELIGIBLE_PLAN")) return errorResponse("NO_ELIGIBLE_PLAN", "There is no unused code to replace.", 409);
      return errorResponse("TEMPORARILY_UNAVAILABLE", "Could not replace your code. Try again.", 503);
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
    return errorResponse("TEMPORARILY_UNAVAILABLE", "Could not replace your code. Try again.", 503);
  }
});
