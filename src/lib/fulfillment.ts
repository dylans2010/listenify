import { backendConfigured, config } from './config'

/**
 * Contract for the Website ⇄ PaidKit fulfillment API (temporary-key flow).
 * See handoff/backend/README.md in this repository for the backend patch.
 *
 * The portal does not use Auth0. After a purchase, the buyer gets a link with a
 * short-lived temporary key. The portal sends that key to the backend and gets
 * the activation code back. All checks happen on the server.
 */

export interface PlanInfo {
  id: string
  name: string
  price_cents: number | null
  currency: string | null
  interval: string | null
}

export interface ClaimResult {
  ok: true
  code: string
  key_id: string
  slot: number
  max_keys: number
  remaining_claims: number
  masked_key: string
  plan: PlanInfo
  issued_at: string
  record_id: string
  temp_key_expires_at: string | null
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
  claimCode(tempKey: string, idempotencyKey: string): Promise<ClaimResult>
  replaceCode(tempKey: string, keyId: string, idempotencyKey: string): Promise<ClaimResult>
}

const ERROR_MESSAGES: Record<string, string> = {
  NOT_CONFIGURED: 'Purchase code claiming is not available on this site yet.',
  RATE_LIMITED: 'Too many attempts. Wait a few minutes and try again.',
  INVALID_TEMP_KEY: 'This purchase link is not valid. Open the link from your purchase confirmation again.',
  TEMP_KEY_EXPIRED: 'This purchase link has expired. Open a fresh link from your purchase confirmation or contact support.',
  TEMP_KEY_USED: 'This purchase link was already used. For safety, an activation code is shown only once.',
  ALREADY_ISSUED: 'All activation codes for this purchase were already issued.',
  ALREADY_REDEEMED: 'This activation code was already redeemed and cannot be replaced.',
  NO_ELIGIBLE_PLAN: 'No paid plan was found for this purchase.',
  INVALID_REQUEST: 'That request could not be processed. Reload the page and try again.',
}

export function messageForError(error: unknown): string {
  if (error instanceof FulfillmentError) {
    return ERROR_MESSAGES[error.code] ?? error.message ?? 'Something went wrong. Try again.'
  }
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong. Try again.'
}

async function callFunction<T>(
  name: string,
  body: Record<string, unknown>,
  idempotencyKey: string,
): Promise<T> {
  if (!backendConfigured()) {
    throw new FulfillmentError('NOT_CONFIGURED', ERROR_MESSAGES.NOT_CONFIGURED, 0)
  }
  let response: Response
  try {
    response = await fetch(`${config.supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.supabaseAnonKey,
        'x-idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw new FulfillmentError(
      'TEMPORARILY_UNAVAILABLE',
      'The service is unreachable. Check your connection and try again.',
      0,
    )
  }
  const payload = (await response.json().catch(() => null)) as
    | (T & { ok?: boolean; error?: { code?: string; message?: string } })
    | null
  if (!response.ok || !payload) {
    const code = payload?.error?.code ?? 'TEMPORARILY_UNAVAILABLE'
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

  claimCode(tempKey, idempotencyKey) {
    return callFunction<ClaimResult>('pk-fulfillment-claim', { temp_key: tempKey }, idempotencyKey)
  },

  replaceCode(tempKey, keyId, idempotencyKey) {
    return callFunction<ClaimResult>(
      'pk-fulfillment-replace',
      { temp_key: tempKey, confirm: 'replace_unused_code', key_id: keyId },
      idempotencyKey,
    )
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

/**
 * Read the temporary key from the purchase return link. The fragment is
 * preferred so the key never reaches server logs. The key is removed from the
 * address bar right away.
 */
export function takeTempKeyFromUrl(): string {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const queryParams = new URLSearchParams(window.location.search)
  const key = (hashParams.get('temp_key') ?? queryParams.get('temp_key') ?? '').trim()

  hashParams.delete('temp_key')
  queryParams.delete('temp_key')
  const hash = hashParams.toString()
  const query = queryParams.toString()
  const clean = `${window.location.pathname}${query ? `?${query}` : ''}${hash ? `#${hash}` : ''}`
  if (window.location.hash || window.location.search) {
    window.history.replaceState({}, document.title, clean)
  }
  return key
}
