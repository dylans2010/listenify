import type { ClaimResult, FulfillmentClient, PlanInfo } from './fulfillment'
import { FulfillmentError } from './fulfillment'

/**
 * Preview-only in-memory mock. This module is dynamically imported only when
 * import.meta.env.DEV and VITE_FULFILLMENT_MOCK=1, so it is never part of a
 * production build. No real purchase, account or key is involved.
 */

const PLAN: PlanInfo = {
  id: 'premium',
  name: 'Listenify Premium',
  price_cents: 599,
  currency: 'USD',
  interval: 'month',
}

const MAX_KEYS = 3

interface MockKey {
  id: string
  slot: number
  code: string
  masked: string
  issued_at: string
}

let keys: MockKey[] = []

function generateMockCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const segment = (offset: number) =>
    Array.from(bytes.slice(offset, offset + 4))
      .map((b) => alphabet[b % alphabet.length])
      .join('')
  return `LSTN-PREMIUM-${segment(0)}-${segment(4)}-${segment(8)}-${segment(12)}`
}

function maskCode(code: string): string {
  const parts = code.split('-')
  return `${parts[0]}-${parts[1]}-••••-${parts[parts.length - 1].slice(-4)}`
}

function makeKey(slot: number): MockKey {
  const code = generateMockCode()
  return {
    id: `mock-key-${slot}-${Math.random().toString(16).slice(2, 10)}`,
    slot,
    code,
    masked: maskCode(code),
    issued_at: new Date().toISOString(),
  }
}

function resultFor(key: MockKey): ClaimResult {
  const remaining = Math.max(0, MAX_KEYS - keys.length)
  return {
    ok: true,
    code: key.code,
    key_id: key.id,
    slot: key.slot,
    max_keys: MAX_KEYS,
    remaining_claims: remaining,
    masked_key: key.masked,
    plan: PLAN,
    issued_at: key.issued_at,
    record_id: 'mock-record-0001',
    temp_key_expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  }
}

export const mockClient: FulfillmentClient = {
  mock: true,

  async claimCode(): Promise<ClaimResult> {
    const scenario = new URLSearchParams(window.location.search).get('scenario')
    if (scenario === 'expired' || scenario === 'used') {
      const code = scenario === 'expired' ? 'TEMP_KEY_EXPIRED' : 'TEMP_KEY_USED'
      throw new FulfillmentError(code, 'Preview purchase link rejected.', 400)
    }
    if (keys.length >= MAX_KEYS) {
      throw new FulfillmentError('ALREADY_ISSUED', 'All activation codes for this purchase were already issued.', 409)
    }
    const usedSlots = new Set(keys.map((key) => key.slot))
    let slot = 1
    while (usedSlots.has(slot)) slot += 1
    const created = makeKey(slot)
    keys.push(created)
    return resultFor(created)
  },

  async replaceCode(_tempKey: string, keyId: string): Promise<ClaimResult> {
    const target = keys.find((key) => key.id === keyId)
    if (!target) throw new FulfillmentError('NO_ELIGIBLE_PLAN', 'That code could not be found.', 404)
    const replacement = makeKey(target.slot)
    target.id = replacement.id
    target.code = replacement.code
    target.masked = replacement.masked
    target.issued_at = replacement.issued_at
    return resultFor(target)
  },
}

export function resetMock(): void {
  keys = []
}
