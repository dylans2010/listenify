// PROPOSAL — temporary-key replace endpoint (one unused device code).
// Review before deploying. Replaces the unused code referenced by key_id with
// a new code for the same device slot and plan. A redeemed code is never
// revoked. Rate limited; requires explicit confirmation and the temp key.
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

    const client = serviceClient();
    const ok = await rateLimit(client, "fulfillment:replace:ip", clientIp(req), 30, 3600);
    if (!ok) return errorResponse("RATE_LIMITED", "Too many replacements. Wait and try again later.", 429);

    const tempDigest = await hmacDigest(pepper, `temp:${tempKey}`);

    const { data: tempRow, error: tempError } = await client.schema("pk_private")
      .from("pk_purchase_temp_keys")
      .select("record_id, plan_id, expires_at, revoked_at")
      .eq("temp_key_digest", tempDigest)
      .maybeSingle();
    if (tempError) {
      return errorResponse("TEMPORARILY_UNAVAILABLE", "Could not replace your code. Try again.", 503);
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

    const { data, error } = await client.schema("pk_private").rpc("pk_fulfillment_temp_replace", {
      p_temp_key_digest: tempDigest,
      p_key_id: keyId,
      p_key_digest: digest,
      p_masked_key: maskKey(code),
      p_now: new Date().toISOString(),
    });
    if (error) {
      const message = String(error.message ?? "");
      if (message.includes("INVALID_TEMP_KEY")) return errorResponse("INVALID_TEMP_KEY", "This purchase link is not valid.", 409);
      if (message.includes("TEMP_KEY_EXPIRED")) return errorResponse("TEMP_KEY_EXPIRED", "This purchase link has expired.", 409);
      if (message.includes("TEMP_KEY_USED")) return errorResponse("TEMP_KEY_USED", "This purchase link was already used.", 409);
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
      remaining_claims: result.remaining_claims,
      masked_key: result.masked_key,
      plan: result.plan,
      issued_at: result.issued_at,
      record_id: result.record_id,
      temp_key_expires_at: result.temp_key_expires_at,
    }, 201);
  } catch {
    return errorResponse("TEMPORARILY_UNAVAILABLE", "Could not replace your code. Try again.", 503);
  }
});
