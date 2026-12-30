/**
 * Public website configuration. Only client-safe values live here.
 * Never put a service_role key, Patreon secret or signing secret in the website.
 */
const env = import.meta.env

const trimSlash = (value: string) => value.replace(/\/+$/, '')

export const config = {
  supabaseUrl: trimSlash((env.VITE_SUPABASE_URL as string | undefined) ?? ''),
  supabaseAnonKey: ((env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim(),
  // Auth0 tenant and audience are public identifiers (they also appear in the app).
  auth0Domain: trimSlash(
    ((env.VITE_AUTH0_DOMAIN as string | undefined) ?? 'dev-evk2iinwihcpe7nf.us.auth0.com').replace(
      /^https?:\/\//,
      '',
    ),
  ),
  auth0ClientId: ((env.VITE_AUTH0_CLIENT_ID as string | undefined) ?? '').trim(),
  auth0Audience: ((env.VITE_AUTH0_AUDIENCE as string | undefined) ?? 'VL3arAVcrm8xFjJL3HK4wK7wEMOQFy3N').trim(),
  auth0RedirectUri: ((env.VITE_AUTH0_REDIRECT_URI as string | undefined) ?? '').trim(),
  /** Preview-only mock mode. Never enabled in a production build. */
  mockRequested: Boolean(env.DEV) && (env.VITE_FULFILLMENT_MOCK as string | undefined) === '1',
}

export const authConfigured = () => Boolean(config.auth0Domain && config.auth0ClientId)
export const backendConfigured = () => Boolean(config.supabaseUrl && config.supabaseAnonKey)

/** Exact callback URL sent to Auth0. Defaults to the current portal URL. */
export function portalRedirectUri(): string {
  if (config.auth0RedirectUri) return config.auth0RedirectUri
  const path = window.location.pathname.replace(/\/?$/, '/')
  return `${window.location.origin}${path}`
}
