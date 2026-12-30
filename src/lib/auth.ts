import { authConfigured, config, portalRedirectUri } from './config'

export interface PortalSession {
  idToken: string
  expiresAt: number
  sub: string
  display: string
}

export interface PortalAuth {
  readonly mock: boolean
  session(): PortalSession | null
  signIn(options?: { prompt?: string }): Promise<void>
  completeSignIn(): Promise<PortalSession | null>
  signOut(): Promise<void>
  switchAccount(): Promise<void>
}

const SESSION_KEY = 'listenify.portal.session'
const PKCE_KEY = 'listenify.portal.pkce'

export class AuthFlowError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return toBase64Url(buf)
}

async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return toBase64Url(new Uint8Array(digest))
}

function readJson<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJson(storage: Storage, key: string, value: unknown): void {
  try {
    if (value === null) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be blocked; the session then lasts for this page only.
  }
}

interface JwtPayload {
  sub?: unknown
  email?: unknown
  name?: unknown
  exp?: unknown
  nonce?: unknown
}

export function decodeJwtPayload(token: string): JwtPayload {
  try {
    const part = token.split('.')[1] ?? ''
    const padded = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4)
    return JSON.parse(atob(padded)) as JwtPayload
  } catch {
    return {}
  }
}

/** Mask an account identifier for display. Never use this for authorization. */
export function maskAccountId(sub: string): string {
  if (sub.length <= 12) return sub
  return `${sub.slice(0, 8)}…${sub.slice(-4)}`
}

export function displayAccount(session: PortalSession): string {
  return session.display || maskAccountId(session.sub)
}

interface PkceState {
  state: string
  verifier: string
  nonce: string
  createdAt: number
}

let memorySession: PortalSession | null = null

function loadSession(): PortalSession | null {
  const stored = readJson<PortalSession>(sessionStorage, SESSION_KEY)
  const session = stored ?? memorySession
  if (!session) return null
  if (session.expiresAt <= Date.now()) {
    writeJson(sessionStorage, SESSION_KEY, null)
    memorySession = null
    return null
  }
  return session
}

function storeSession(session: PortalSession | null): void {
  memorySession = session
  writeJson(sessionStorage, SESSION_KEY, session)
}

function authorizeUrl(params: Record<string, string>): string {
  const url = new URL(`https://${config.auth0Domain}/authorize`)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return url.toString()
}

export const liveAuth: PortalAuth = {
  mock: false,

  session: loadSession,

  async signIn(options = {}) {
    if (!authConfigured()) {
      throw new AuthFlowError('NOT_CONFIGURED', 'Sign-in is not configured for this site yet.')
    }
    const verifier = randomToken(48)
    const state = randomToken(24)
    const nonce = randomToken(24)
    const pkce: PkceState = { state, verifier, nonce, createdAt: Date.now() }
    writeJson(sessionStorage, PKCE_KEY, pkce)
    const url = authorizeUrl({
      response_type: 'code',
      client_id: config.auth0ClientId,
      redirect_uri: portalRedirectUri(),
      scope: 'openid profile email',
      audience: config.auth0Audience,
      state,
      nonce,
      code_challenge: await sha256Base64Url(verifier),
      code_challenge_method: 'S256',
      ...(options.prompt ? { prompt: options.prompt } : {}),
    })
    window.location.assign(url)
  },

  async completeSignIn() {
    const params = new URLSearchParams(window.location.search)
    const code = params.get('code')
    const state = params.get('state')
    const error = params.get('error')
    if (!code && !state && !error) return null

    const stripUrl = () => {
      params.delete('code')
      params.delete('state')
      params.delete('error')
      params.delete('error_description')
      const query = params.toString()
      const clean = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
      window.history.replaceState({}, document.title, clean)
    }

    const pkce = readJson<PkceState>(sessionStorage, PKCE_KEY)
    writeJson(sessionStorage, PKCE_KEY, null)

    if (error) {
      stripUrl()
      throw new AuthFlowError(
        error,
        error === 'access_denied'
          ? 'Sign-in was cancelled. You can sign in again when you are ready.'
          : 'Sign-in could not be completed. Try again.',
      )
    }
    if (!code || !state || !pkce) {
      stripUrl()
      throw new AuthFlowError('INVALID_STATE', 'Your sign-in started in another tab or expired. Sign in again.')
    }
    if (pkce.state !== state || Date.now() - pkce.createdAt > 10 * 60 * 1000) {
      stripUrl()
      throw new AuthFlowError('INVALID_STATE', 'Your sign-in started in another tab or expired. Sign in again.')
    }

    let response: Response
    try {
      response = await fetch(`https://${config.auth0Domain}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: config.auth0ClientId,
          code,
          code_verifier: pkce.verifier,
          redirect_uri: portalRedirectUri(),
        }),
      })
    } catch {
      stripUrl()
      throw new AuthFlowError('NETWORK', 'Could not reach sign-in. Check your connection and try again.')
    }
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
    stripUrl()
    if (!response.ok || typeof body.id_token !== 'string') {
      throw new AuthFlowError('TOKEN_EXCHANGE_FAILED', 'Sign-in could not be completed. Try again.')
    }
    const payload = decodeJwtPayload(body.id_token)
    const sub = typeof payload.sub === 'string' ? payload.sub : ''
    if (!sub) throw new AuthFlowError('INVALID_SESSION', 'Sign-in did not return an account. Try again.')
    if (pkce.nonce && typeof payload.nonce === 'string' && payload.nonce !== pkce.nonce) {
      throw new AuthFlowError('INVALID_SESSION', 'Sign-in could not be verified. Try again.')
    }
    const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 3600
    const jwtExp = typeof payload.exp === 'number' ? payload.exp * 1000 : Date.now() + expiresIn * 1000
    const expiresAt = Math.min(jwtExp, Date.now() + expiresIn * 1000) - 30_000
    const display =
      typeof payload.email === 'string'
        ? payload.email
        : typeof payload.name === 'string'
          ? payload.name
          : maskAccountId(sub)
    const session: PortalSession = { idToken: body.id_token, expiresAt, sub, display }
    storeSession(session)
    return session
  },

  async signOut() {
    storeSession(null)
    if (!authConfigured()) return
    const returnTo = portalRedirectUri()
    const url = new URL(`https://${config.auth0Domain}/v2/logout`)
    url.searchParams.set('client_id', config.auth0ClientId)
    url.searchParams.set('returnTo', returnTo)
    window.location.assign(url.toString())
  },

  async switchAccount() {
    storeSession(null)
    await liveAuth.signIn({ prompt: 'login' })
  },
}

/** Clear the stored session without redirecting (used when a token is rejected). */
export function clearSession(): void {
  storeSession(null)
}
