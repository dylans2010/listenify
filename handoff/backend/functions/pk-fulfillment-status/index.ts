// PROPOSAL — Phase 4.1 fulfillment status endpoint. Review before deploying.
// Returns the signed-in account's Patreon state, fulfillment state and
// entitlements. It never returns a raw activation key.
import { preflight, json, errorResponse } from "../_shared/paidkit.ts";
import {
  serviceClient, verifyAuth0User, rateLimit, clientIp, methodNotAllowed,
} from "../_shared/server.ts";
import {
  getPatreonConfig, getPatreonLinkByAccount, reconcilePatreonLink, type PatreonLinkRow,
} from "../_shared/patreon.ts";
import { buildEntitlementState } from "../_shared/entitlements.ts";

type Client = ReturnType<typeof serviceClient>;

async function membershipPlan(client: Client, planId: string | null) {
  if (!planId) return null;
  const { data } = await client.from("pk_plans").select("id, name, metadata").eq("id", planId).maybeSingle();
  if (!data) return null;
  const metadata = (data.metadata ?? {}) as Record<string, unknown>;
  const pricing = (metadata.pricing ?? {}) as Record<string, unknown>;
  return {
    id: String(data.id),
    name: String(data.name),
    price_cents: typeof pricing.monthly_usd_cents === "number" ? pricing.monthly_usd_cents : null,
    currency: typeof metadata.currency === "string" ? metadata.currency : "USD",
    interval: "month",
  };
}

function patreonState(link: PatreonLinkRow | null, membership: Record<string, unknown> | null): string {
  if (!link) return "not_connected";
  if (link.connection_status === "reauthorization_required") return "reauthorization_required";
  if (link.connection_status === "disconnected") return "not_connected";
  const vs = (membership?.verification_status as string | null) ?? link.last_verification_status;
  if (!vs) return "pending_verification";
  if (vs === "verified") {
    const verifiedAt = membership?.verified_at ? Date.parse(String(membership.verified_at)) : 0;
    return verifiedAt > 0 && Date.now() - verifiedAt <= 168 * 3600_000 ? "active" : "stale";
  }
  if (vs === "pending") return "pending_verification";
  return vs;
}

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return methodNotAllowed();
  try {
    const user = await verifyAuth0User(req);
    if (user instanceof Response) return user;

    const client = serviceClient();
    const ok = await rateLimit(client, "fulfillment:status:account", user.accountId, 60, 60) &&
      await rateLimit(client, "fulfillment:status:ip", clientIp(req), 120, 60);
    if (!ok) return errorResponse("RATE_LIMITED", "Too many requests. Try again shortly.", 429);

    const config = await getPatreonConfig(client);
    let link = await getPatreonLinkByAccount(client, user.accountId);

    const loadMembership = async (): Promise<Record<string, unknown> | null> => {
      const { data } = await client.schema("pk_private").from("pk_patreon_memberships")
        .select("patron_status, last_charge_status, entitled_tier_ids, mapped_plan_id, verification_status, verification_error, verified_at")
        .eq("account_id", user.accountId).maybeSingle();
      return (data as Record<string, unknown> | null) ?? null;
    };

    let membership = await loadMembership();
    const verifiedAt = membership?.verified_at ? Date.parse(String(membership.verified_at)) : 0;
    if (link && link.connection_status === "connected" && (!verifiedAt || Date.now() - verifiedAt > 5 * 60_000)) {
      await reconcilePatreonLink(client, link, { forceRefresh: false });
      link = await getPatreonLinkByAccount(client, user.accountId);
      membership = await loadMembership();
    }

    const { data: webRow } = await client.schema("pk_private").from("pk_configuration")
      .select("value").eq("key", "fulfillment_web_config").maybeSingle();
    const webConfig = (webRow?.value ?? {}) as Record<string, unknown>;
    const fulfillmentEnabled = webConfig.enabled === true;

    const { data: record } = await client.schema("pk_private").from("pk_fulfillment_records")
      .select("id, state, plan_id, issued_count, issued_at, redeemed_at, replaced_count, reason_code")
      .eq("account_id", user.accountId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: keyRows } = record?.id
      ? await client.schema("pk_private").from("pk_fulfillment_keys")
        .select("id, slot, masked_key, state, issued_at, redeemed_at")
        .eq("record_id", record.id)
        .order("slot", { ascending: false })
      : { data: null };
    const keys = ((keyRows ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      slot: Number(row.slot),
      masked_key: String(row.masked_key),
      state: String(row.state),
      issued_at: String(row.issued_at),
      redeemed_at: (row.redeemed_at as string | null) ?? null,
    }));

    const pStatus = patreonState(link, membership);
    const mappedPlanId = pStatus === "active" ? ((membership?.mapped_plan_id as string | null) ?? null) : null;
    const planRow = mappedPlanId ? await membershipPlan(client, mappedPlanId) : null;
    const { data: planMeta } = mappedPlanId
      ? await client.from("pk_plans").select("metadata").eq("id", mappedPlanId).maybeSingle()
      : { data: null };
    const planMetadata = (planMeta?.metadata ?? {}) as Record<string, unknown>;
    const fulfillmentMeta = (planMetadata.fulfillment ?? {}) as Record<string, unknown>;
    const maxKeys = Math.min(10, Math.max(1, Number(fulfillmentMeta.max_keys ?? 1) || 1));
    const issuedCount = keys.length;
    const remaining = Math.max(0, maxKeys - issuedCount);
    const hasUnused = keys.some((key) => key.state === "unused");
    const hasRedeemed = keys.some((key) => key.state === "redeemed");

    let fState = "awaiting_link";
    if (!link) fState = "awaiting_link";
    else if (pStatus === "active" && mappedPlanId && fulfillmentEnabled) {
      if (hasRedeemed && remaining === 0) fState = "redeemed";
      else if (issuedCount > 0) fState = "issued";
      else fState = "eligible";
    } else if (pStatus === "active" && mappedPlanId) {
      // Legacy link-granted access (grandfathered). No code is issued.
      fState = hasRedeemed ? "redeemed" : "ineligible";
    } else if (pStatus === "pending_verification" || pStatus === "stale") {
      fState = "awaiting_verification";
    } else if (pStatus === "error") {
      fState = "retryable_error";
    } else {
      fState = "ineligible";
    }

    const plan = planRow;
    const canClaimPlan = (fState === "eligible" || fState === "issued") && remaining > 0;
    const unusedKey = keys.find((key) => key.state === "unused");
    const entitlementState = (await buildEntitlementState(user.accountId, client)) as Record<string, unknown>;
    const entitlements = (entitlementState.entitlements ?? []) as Array<Record<string, unknown>>;

    return json({
      ok: true,
      server_time: new Date().toISOString(),
      account: { id: user.accountId },
      patreon: {
        connected: Boolean(link && link.connection_status === "connected"),
        status: pStatus,
        linked_at: link?.linked_at ?? null,
        last_verified_at: (membership?.verified_at as string | null) ?? link?.last_verified_at ?? null,
        creator_url: config.creator_url || null,
      },
      membership: plan
        ? {
            plan,
            patron_status: (membership?.patron_status as string | null) ?? null,
            verified_at: (membership?.verified_at as string | null) ?? null,
          }
        : null,
      fulfillment: {
        state: fState,
        record_id: record?.id ?? null,
        can_claim: canClaimPlan,
        can_claim_more: canClaimPlan && issuedCount > 0,
        can_replace: (fState === "eligible" || fState === "issued" || fState === "redeemed") && hasUnused,
        max_keys: mappedPlanId ? maxKeys : 1,
        issued_count: issuedCount,
        remaining_claims: mappedPlanId ? remaining : 0,
        keys,
        issued_at: record?.issued_at ?? null,
        redeemed_at: record?.redeemed_at ?? null,
        replaced_count: Number(record?.replaced_count ?? 0),
        masked_key: unusedKey?.masked_key ?? null,
        plan: ["redeemed", "issued", "eligible"].includes(fState) ? plan : null,
        reason_code: ["eligible", "issued", "redeemed"].includes(fState) ? null : pStatus,
      },
      entitlements,
    });
  } catch {
    return errorResponse("TEMPORARILY_UNAVAILABLE", "Claim status is temporarily unavailable. Try again shortly.", 503);
  }
});
