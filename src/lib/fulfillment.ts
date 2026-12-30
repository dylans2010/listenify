import { backendConfigured, config } from './config'
import type { PortalSession } from './auth'

/**
 * Contract for the Website ⇄ PaidKit fulfillment API.
 * See handoff/backend/README.md in this repository for the backend patch that
 * implements these routes. All authorization and eligibility checks are done
 * on the server; the website only displays what the server returns.
 */

export type FulfillmentState =
  | 'awaiting_link'
  | 'awaiting_verification'
  | 'eligible'
  | 'issued'
  | 'redeemed'
  | 'ineligible'
  | 'retryable_error'
  | 'terminal_error'
  | 'superseded'

export type PatreonStatus =
  | 'not_connected'
  | 'active'
  | 'pending_verification'
  | 'stale'
  | 'no_membership'
  | 'free_member'
  | 'cancelled'
  | 'declined'
  | 'unknown_tier'
  | 'reauthorization_required'
  | 'error'

export interface PlanInfo {
  id: string
  name: string
  price_cents: number | null
  currency: string | null
  interval: string | null
}

export type FulfillmentKeyState = 'unused' | 'redeemed' | 'revoked'

export interface FulfillmentKeyInfo {
  /** Opaque reference used to replace this unused code. Never the code itself. */
  id: string
  /** Device slot number, starting at 1. */
  slot: number
  masked_key: string
  state: FulfillmentKeyState
  issued_at: string
  redeemed_at: string | null
}

export interface FulfillmentInfo {
  state: FulfillmentState
  record_id: string | null
  /** True when the next code (first or extra device code) can be claimed now. */
  can_claim: boolean
  /** True when the plan allows more device codes than have been issued. */
  can_claim_more: boolean
  can_replace: boolean
  /** Total codes this plan allows per membership (1 = only the primary code). */
  max_keys: number
  issued_count: number
  remaining_claims: number
  /** Issued device codes, newest first. Never contains a plaintext code. */
  keys: FulfillmentKeyInfo[]
  issued_at: string | null
  redeemed_at: string | null
  replaced_count: number
  masked_key: string | null
  plan: PlanInfo | null
  reason_code: string | null
}

export interface EntitlementInfo {
  plan_id: string
  plan_name: string
  source: 'license' | 'admin_grant' | 'promotion' | 'migration' | 'patreon' | string
  active: boolean
  expires_at: string | null
  is_lifetime: boolean
  revoked_at: string | null
}

export interface FulfillmentStatus {
  ok: true
  server_time: string
  account: { id: string }
  patreon: {
    connected: boolean
    status: PatreonStatus
    linked_at: string | null
    last_verified_at: string | null
    creator_url: string | null
  }
  membership: {
    plan: PlanInfo | null
    patron_status: string | null
    verified_at: string | null
  } | null
  fulfillment: FulfillmentInfo
  entitlements: EntitlementInfo[]
}

export interface ClaimResult {
  ok: true
  code: string
  key_id: string
  slot: number
  max_keys: number
  masked_key: string
  plan: PlanInfo
  issued_at: string
  record_id: string
}

export class FulfillmentError extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status = 0) {
    super(message)
    this.code = code
    this.status = status
  }
}

export interface FulfillmentClient {
  readonly mock: boolean
  getStatus(session: PortalSession): Promise<FulfillmentStatus>
  claimCode(session: PortalSession, idempotencyKey: string): Promise<ClaimResult>
  replaceCode(session: PortalSession, keyId: string, idempotencyKey: string): Promise<ClaimResult>
  startPatreonConnect(
    session: PortalSession,
  ): Promise<{ authorize_url?: string; completed?: boolean }>
  refreshMembership(session: PortalSession): Promise<FulfillmentStatus>
  disconnectPatreon(session: PortalSession): Promise<FulfillmentStatus>
}

const ERROR_MESSAGES: Record<string, string> = {
  AUTHENTICATION_REQUIRED: 'Your session has expired. Sign in again to continue.',
  NOT_CONFIGURED: 'Purchase code claiming is not available on this site yet.',
  NOT_LINKED: 'Connect your Patreon account first.',
  PATREON_NOT_CONFIGURED: 'Patreon linking is not available right now. Try again later.',
  PATREON_ALREADY_LINKED: 'This Listenify account is already linked to a Patreon account.',
  RATE_LIMITED: 'Too many attempts. Wait a few minutes and try again.',
  MEMBERSHIP_UNVERIFIED: 'We could not verify an active paid membership yet.',
  ALREADY_ISSUED: 'A code was already issued for this membership.',
  ALREADY_REDEEMED: 'This membership is already active. No new code is needed.',
  NO_ELIGIBLE_PLAN: 'No paid plan was found for this membership.',
  UNKNOWN_TIER: 'This Patreon tier is not mapped to a Listenify plan.',
  ACCOUNT_CONFLICT: 'This Patreon membership is linked to a different Listenify account.',
  INVALID_REQUEST: 'That request could not be processed. Reload the page and try again.',
}

export function messageForError(error: unknown): string {
  if (error instanceof FulfillmentError) {
    return ERROR_MESSAGES[error.code] ?? error.message ?? 'Something went wrong. Try again.'
  }
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong. Try again.'
}

interface FunctionOptions {
  idempotencyKey?: string
}

async function callFunction<T>(
  name: string,
  body: Record<string, unknown>,
  session: PortalSession,
  options: FunctionOptions = {},
): Promise<T> {
  if (!backendConfigured()) {
    throw new FulfillmentError('NOT_CONFIGURED', ERROR_MESSAGES.NOT_CONFIGURED, 0)
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: config.supabaseAnonKey,
    Authorization: `Bearer ${session.idToken}`,
  }
  if (options.idempotencyKey) headers['x-idempotency-key'] = options.idempotencyKey
  let response: Response
  try {
    response = await fetch(`${config.supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw new FulfillmentError('TEMPORARILY_UNAVAILABLE', 'The service is unreachable. Check your connection and try again.', 0)
  }
  const payload = (await response.json().catch(() => null)) as
    | (T & { ok?: boolean; error?: { code?: string; message?: string } })
    | null
  if (!response.ok || !payload) {
    const code = payload?.error?.code ?? (response.status === 401 ? 'AUTHENTICATION_REQUIRED' : 'TEMPORARILY_UNAVAILABLE')
    const message =
      ERROR_MESSAGES[code] ??
      payload?.error?.message ??
      (response.status >= 500
        ? 'The service is temporarily unavailable. Try again shortly.'
        : 'The request could not be completed. Try again.')
    throw new FulfillmentError(code, message, response.status)
  }
  return payload as T
}

export const liveClient: FulfillmentClient = {
  mock: false,

  getStatus(session) {
    return callFunction<FulfillmentStatus>('pk-fulfillment-status', {}, session)
  },

  claimCode(session, idempotencyKey) {
    return callFunction<ClaimResult>('pk-fulfillment-claim', {}, session, { idempotencyKey })
  },

  replaceCode(session, keyId, idempotencyKey) {
    return callFunction<ClaimResult>(
      'pk-fulfillment-replace',
      { confirm: 'replace_unused_code', key_id: keyId },
      session,
      { idempotencyKey },
    )
  },

  async startPatreonConnect(session) {
    const result = await callFunction<{ ok: true; authorize_url?: string }>(
      'pk-patreon-link',
      {
        action: 'connect',
        // Web continuation is validated against an allowlist by the backend.
        client: 'web',
        return_origin: window.location.origin,
        return_path: '/purchase-code/',
      },
      session,
    )
    return { authorize_url: result.authorize_url }
  },

  async refreshMembership(session) {
    await callFunction<{ ok: true }>('pk-patreon-link', { action: 'refresh' }, session)
    return liveClient.getStatus(session)
  },

  async disconnectPatreon(session) {
    await callFunction<{ ok: true }>('pk-patreon-link', { action: 'disconnect' }, session)
    return liveClient.getStatus(session)
  },
}

/** New idempotency key for one claim or replace attempt. */
export function newIdempotencyKey(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function formatPrice(plan: PlanInfo | null): string {
  if (!plan || plan.price_cents == null) return ''
  const currency = plan.currency || 'USD'
  try {
    const value = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: plan.price_cents % 100 === 0 ? 0 : 2,
    }).format(plan.price_cents / 100)
    return plan.interval === 'month' ? `${value} / month` : plan.interval ? `${value} / ${plan.interval}` : value
  } catch {
    return `$${(plan.price_cents / 100).toFixed(2)}`
  }
}

export function formatDate(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
