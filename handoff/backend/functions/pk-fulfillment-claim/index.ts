// PROPOSAL — temporary-key claim endpoint (primary + extra device codes).
// Review before deploying. No Auth0 token is required. The buyer receives a
// short-lived temporary key after purchase; the website sends it in the body.
// The server checks the key and issues the next plan-bound, single-use
// activation code atomically. Plaintext is returned once.
import { preflight, json, errorResponse, formatKey, maskKey, hmacDigest } from "../_shared/paidkit.ts";
import {
  serviceClient, rateLimit, clientIp, methodNotAllowed, readJson,
} from "../_shared/server.ts";

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return methodNotAllowed();
  try {
    const pepper = Deno.env.get("PK_KEY_PEPPER");
    if (!pepper) return errorResponse("TEMPORARILY_UNAVAILABLE", "Paid Plans are temporarily unavailable.", 503);

    const body = await readJson(req);
    const tempKey = typeof body.temp_key === "string" ? body.temp_key.trim() : "";
    if (tempKey.length < 32 || tempKey.length > 256) {
      return errorResponse("INVALID_TEMP_KEY", "This purchase link is not valid.", 409);
    }
    const idempotencyKey = (req.headers.get("x-idempotency-key") ?? "").trim().slice(0, 128);
    if (idempotencyKey.length < 8) {
      return errorResponse("INVALID_REQUEST", "A valid idempotency key is required.", 400);
    }

    const client = serviceClient();
    const ok = await rateLimit(client, "fulfillment:claim:ip", clientIp(req), 60, 900);
    if (!ok) return errorResponse("RATE_LIMITED", "Too many attempts. Wait a few minutes and try again.", 429);

    // Domain-separated digest of the temporary key. The plaintext is never stored.
    const tempDigest = await hmacDigest(pepper, `temp:${tempKey}`);

    const { data: tempRow, error: tempError } = await client.schema("pk_private")
      .from("pk_purchase_temp_keys")
      .select("record_id, plan_id, expires_at, revoked_at")
      .eq("temp_key_digest", tempDigest)
      .maybeSingle();
    if (tempError) {
      return errorResponse("TEMPORARILY_UNAVAILABLE", "Could not create your code. Try again.", 503);
    }
    if (!tempRow) return errorResponse("INVALID_TEMP_KEY", "This purchase link is not valid.", 409);
    if (tempRow.revoked_at) return errorResponse("TEMP_KEY_USED", "This purchase link was already used.", 409);
    if (new Date(String(tempRow.expires_at)).getTime() <= Date.now()) {
      return errorResponse("TEMP_KEY_EXPIRED", "This purchase link has expired.", 409);
    }

    const planId = String(tempRow.plan_id);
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
    const code = formatKey(format, planId);
    const digest = await hmacDigest(pepper, code);

    const { data, error } = await client.schema("pk_private").rpc("pk_fulfillment_temp_claim", {
      p_temp_key_digest: tempDigest,
      p_key_digest: digest,
      p_masked_key: maskKey(code),
      p_now: new Date().toISOString(),
    });
    if (error) {
      const message = String(error.message ?? "");
      if (message.includes("INVALID_TEMP_KEY")) return errorResponse("INVALID_TEMP_KEY", "This purchase link is not valid.", 409);
      if (message.includes("TEMP_KEY_EXPIRED")) return errorResponse("TEMP_KEY_EXPIRED", "This purchase link has expired.", 409);
      if (message.includes("TEMP_KEY_USED")) return errorResponse("TEMP_KEY_USED", "This purchase link was already used.", 409);
      if (message.includes("ALREADY_ISSUED")) return errorResponse("ALREADY_ISSUED", "All activation codes for this purchase were already issued.", 409);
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
      remaining_claims: result.remaining_claims,
      masked_key: result.masked_key,
      plan: result.plan,
      issued_at: result.issued_at,
      record_id: result.record_id,
      temp_key_expires_at: result.temp_key_expires_at,
    }, 201);
  } catch {
    return errorResponse("TEMPORARILY_UNAVAILABLE", "Could not create your code. Try again.", 503);
  }
});
