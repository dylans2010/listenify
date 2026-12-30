import type { PortalAuth, PortalSession } from './auth'
import type {
  ClaimResult,
  FulfillmentClient,
  FulfillmentKeyInfo,
  FulfillmentState,
  FulfillmentStatus,
  PlanInfo,
  PatreonStatus,
} from './fulfillment'
import { FulfillmentError } from './fulfillment'

/**
 * Preview-only in-memory mock. This module is dynamically imported only when
 * import.meta.env.DEV and VITE_FULFILLMENT_MOCK=1, so it is never part of a
 * production build. No real account, key or payment is involved.
 */

export type MockScenario =
  | 'eligible'
  | 'issued'
  | 'redeemed'
  | 'not_linked'
  | 'pending'
  | 'no_membership'
  | 'declined'
  | 'unknown_tier'
  | 'reauth'
  | 'error'
  | 'independent'

export const MOCK_SCENARIOS: Array<{ id: MockScenario; label: string }> = [
  { id: 'eligible', label: 'Eligible, not claimed' },
  { id: 'issued', label: 'Codes issued (not shown)' },
  { id: 'redeemed', label: 'Already redeemed / active' },
  { id: 'not_linked', label: 'Patreon not linked' },
  { id: 'pending', label: 'Verification pending' },
  { id: 'no_membership', label: 'No Patreon membership' },
  { id: 'declined', label: 'Payment declined' },
  { id: 'unknown_tier', label: 'Unknown tier' },
  { id: 'reauth', label: 'Reauthorization required' },
  { id: 'error', label: 'Provider error (retry)' },
  { id: 'independent', label: 'Active independent grant' },
]

const PLANS: Record<string, PlanInfo> = {
  plus: { id: 'plus', name: 'Listenify Plus', price_cents: 199, currency: 'USD', interval: 'month' },
  pro: { id: 'pro', name: 'Listenify Pro', price_cents: 399, currency: 'USD', interval: 'month' },
  premium: { id: 'premium', name: 'Listenify Premium', price_cents: 599, currency: 'USD', interval: 'month' },
  unlimited: { id: 'unlimited', name: 'Listenify Unlimited', price_cents: 899, currency: 'USD', interval: 'month' },
  one: { id: 'one', name: 'Listenify One', price_cents: 1199, currency: 'USD', interval: 'month' },
}

/** Proposed per-plan code allowances: one primary code plus extra device codes. */
const PLAN_MAX_KEYS: Record<string, number> = {
  plus: 1,
  pro: 2,
  premium: 3,
  unlimited: 4,
  one: 5,
}

interface MockKey {
  id: string
  slot: number
  code: string
  masked: string
  state: 'unused' | 'redeemed' | 'revoked'
  issued_at: string
  redeemed_at: string | null
}

function generateMockCode(planId: string): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const segment = (offset: number) =>
    Array.from(bytes.slice(offset, offset + 4))
      .map((b) => alphabet[b % alphabet.length])
      .join('')
  return `LSTN-${planId.toUpperCase()}-${segment(0)}-${segment(4)}-${segment(8)}-${segment(12)}`
}

function maskCode(code: string): string {
  const parts = code.split('-')
  return `${parts[0]}-${parts[1]}-••••-${parts[parts.length - 1].slice(-4)}`
}

function makeKey(planId: string, slot: number): MockKey {
  const code = generateMockCode(planId)
  return {
    id: `mock-key-${slot}-${Math.random().toString(16).slice(2, 10)}`,
    slot,
    code,
    masked: maskCode(code),
    state: 'unused',
    issued_at: new Date(Date.now() - (10 - slot) * 120_000).toISOString(),
    redeemed_at: null,
  }
}

let scenario: MockScenario = 'eligible'
let keys: MockKey[] = []
let replacedCount = 0

const RECORD_ID = 'mock-record-0001'
const MOCK_PLAN_ID = 'premium'

function seedScenario(next: MockScenario) {
  scenario = next
  replacedCount = 0
  if (next === 'issued') {
    keys = [makeKey(MOCK_PLAN_ID, 1)]
  } else if (next === 'redeemed') {
    const key = makeKey(MOCK_PLAN_ID, 2)
    key.state = 'redeemed'
    key.redeemed_at = new Date(Date.now() - 1800_000).toISOString()
    keys = [key]
  } else {
    keys = []
  }
}

seedScenario('eligible')

export function getMockScenario(): MockScenario {
  return scenario
}

export function setMockScenario(next: MockScenario) {
  seedScenario(next)
}

export const mockSession: PortalSession = {
  idToken: 'mock-preview-token',
  expiresAt: Date.now() + 6 * 3600_000,
  sub: 'auth0|preview0000000000000001',
  display: 'preview@listenify.test',
}

export const mockAuth: PortalAuth = {
  mock: true,
  session: () => mockSession,
  async signIn() {},
  async completeSignIn() {
    return mockSession
  },
  async signOut() {},
  async switchAccount() {},
}

const now = () => new Date().toISOString()

function publicKeys(): FulfillmentKeyInfo[] {
  return [...keys]
    .sort((a, b) => b.slot - a.slot)
    .map((key) => ({
      id: key.id,
      slot: key.slot,
      masked_key: key.masked,
      state: key.state,
      issued_at: key.issued_at,
      redeemed_at: key.redeemed_at,
    }))
}

function resultFor(key: MockKey, maxKeys: number): ClaimResult {
  return {
    ok: true,
    code: key.code,
    key_id: key.id,
    slot: key.slot,
    max_keys: maxKeys,
    masked_key: key.masked,
    plan: PLANS[MOCK_PLAN_ID],
    issued_at: key.issued_at,
    record_id: RECORD_ID,
  }
}

function membershipInfo(next: MockScenario): FulfillmentStatus['patreon'] {
  const linked = next !== 'not_linked'
  const statusMap: Record<MockScenario, PatreonStatus> = {
    eligible: 'active',
    issued: 'active',
    redeemed: 'active',
    independent: 'active',
    not_linked: 'not_connected',
    pending: 'pending_verification',
    no_membership: 'no_membership',
    declined: 'declined',
    unknown_tier: 'unknown_tier',
    reauth: 'reauthorization_required',
    error: 'error',
  }
  return {
    connected: linked && next !== 'reauth',
    status: statusMap[next],
    linked_at: linked ? new Date(Date.now() - 86400_000).toISOString() : null,
    last_verified_at: linked && next !== 'pending' ? now() : null,
    creator_url: 'https://www.patreon.com/c/buy_listenify',
  }
}

export const mockClient: FulfillmentClient = {
  mock: true,

  async getStatus(): Promise<FulfillmentStatus> {
    const current = scenario
    const patreon = membershipInfo(current)
    const maxKeys = PLAN_MAX_KEYS[MOCK_PLAN_ID]
    const issuedCount = keys.length
    const remaining = Math.max(0, maxKeys - issuedCount)
    const hasRedeemed = keys.some((key) => key.state === 'redeemed')
    const hasUnused = keys.some((key) => key.state === 'unused')

    let state: FulfillmentState = 'eligible'
    if (current === 'not_linked') state = 'awaiting_link'
    else if (current === 'pending') state = 'awaiting_verification'
    else if (current === 'issued') state = 'issued'
    else if (current === 'redeemed') state = 'redeemed'
    else if (current === 'eligible') state = 'eligible'
    else if (current === 'error') state = 'retryable_error'
    else state = 'ineligible'

    const hasPaidMembership =
      current !== 'not_linked' &&
      current !== 'no_membership' &&
      current !== 'declined' &&
      current !== 'unknown_tier'
    const plan = hasPaidMembership ? PLANS[MOCK_PLAN_ID] : null
    const canClaimPlan = current === 'eligible' || current === 'issued'

    const entitlements: FulfillmentStatus['entitlements'] = []
    if (current === 'redeemed') {
      entitlements.push({
        plan_id: 'premium',
        plan_name: 'Listenify Premium',
        source: 'patreon',
        active: true,
        expires_at: new Date(Date.now() + 25 * 86400_000).toISOString(),
        is_lifetime: false,
        revoked_at: null,
      })
    }
    if (current === 'independent') {
      entitlements.push({
        plan_id: 'plus',
        plan_name: 'Listenify Plus',
        source: 'admin_grant',
        active: true,
        expires_at: null,
        is_lifetime: true,
        revoked_at: null,
      })
    }

    const unused = keys.find((key) => key.state === 'unused')

    return {
      ok: true,
      server_time: now(),
      account: { id: mockSession.sub },
      patreon,
      membership: patreon.connected
        ? {
            plan: current === 'unknown_tier' ? null : plan,
            patron_status:
              current === 'declined'
                ? 'declined'
                : current === 'no_membership'
                  ? 'former_patron'
                  : hasPaidMembership
                    ? 'active_patron'
                    : null,
            verified_at: patreon.last_verified_at,
          }
        : null,
      fulfillment: {
        state,
        record_id: keys.length > 0 || current === 'eligible' ? RECORD_ID : null,
        can_claim: canClaimPlan && remaining > 0,
        can_claim_more: canClaimPlan && issuedCount > 0 && remaining > 0,
        can_replace: (canClaimPlan || hasRedeemed) && hasUnused,
        max_keys: hasPaidMembership ? maxKeys : 1,
        issued_count: issuedCount,
        remaining_claims: hasPaidMembership ? remaining : 0,
        keys: publicKeys(),
        issued_at: keys.length > 0 ? keys[keys.length - 1].issued_at : null,
        redeemed_at: hasRedeemed
          ? (keys.find((key) => key.redeemed_at)?.redeemed_at ?? null)
          : null,
        replaced_count: replacedCount,
        masked_key: unused?.masked ?? null,
        plan,
        reason_code:
          current === 'not_linked'
            ? 'awaiting_link'
            : current === 'pending'
              ? 'verification_pending'
              : current === 'no_membership'
                ? 'no_membership'
                : current === 'declined'
                  ? 'patreon_declined'
                  : current === 'unknown_tier'
                    ? 'unknown_tier'
                    : current === 'reauth'
                      ? 'reauthorization_required'
                      : current === 'error'
                        ? 'provider_unavailable'
                        : current === 'independent'
                          ? 'independent_grant'
                          : null,
      },
      entitlements,
    }
  },

  async claimCode(): Promise<ClaimResult> {
    if (scenario !== 'eligible' && scenario !== 'issued') {
      throw new FulfillmentError('NO_ELIGIBLE_PLAN', 'This membership cannot claim a code right now.', 409)
    }
    const maxKeys = PLAN_MAX_KEYS[MOCK_PLAN_ID]
    if (keys.length >= maxKeys) {
      throw new FulfillmentError('ALREADY_ISSUED', 'All device codes for this plan were already issued.', 409)
    }
    const usedSlots = new Set(keys.map((key) => key.slot))
    let slot = 1
    while (usedSlots.has(slot)) slot += 1
    const created = makeKey(MOCK_PLAN_ID, slot)
    keys.push(created)
    scenario = 'issued'
    return resultFor(created, maxKeys)
  },

  async replaceCode(_session: PortalSession, keyId: string, _idempotencyKey: string): Promise<ClaimResult> {
    const maxKeys = PLAN_KEY_MAX()
    const target = keys.find((key) => key.id === keyId)
    if (!target) throw new FulfillmentError('NO_ELIGIBLE_PLAN', 'That code could not be found.', 404)
    if (target.state === 'redeemed') {
      throw new FulfillmentError('ALREADY_REDEEMED', 'An active code cannot be replaced.', 409)
    }
    const replacement = makeKey(MOCK_PLAN_ID, target.slot)
    target.id = replacement.id
    target.code = replacement.code
    target.masked = replacement.masked
    target.issued_at = replacement.issued_at
    replacedCount += 1
    return resultFor(target, maxKeys)
  },

  async startPatreonConnect() {
    if (scenario === 'not_linked' || scenario === 'no_membership') {
      scenario = 'eligible'
      keys = []
      return { completed: true }
    }
    return { completed: true }
  },

  async refreshMembership() {
    if (scenario === 'pending') scenario = 'eligible'
    else if (scenario === 'error') scenario = 'eligible'
    return mockClient.getStatus(mockSession)
  },

  async disconnectPatreon() {
    scenario = 'not_linked'
    keys = []
    return mockClient.getStatus(mockSession)
  },
}

function PLAN_KEY_MAX(): number {
  return PLAN_MAX_KEYS[MOCK_PLAN_ID]
}

export function randomMockIdempotencyKey(): string {
  return `mock-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
