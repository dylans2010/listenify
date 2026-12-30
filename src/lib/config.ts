/**
 * Public website configuration. Only client-safe values live here.
 * Never put a service_role key, Patreon secret or signing secret in the website.
 */
const env = import.meta.env

const trimSlash = (value: string) => value.replace(/\/+$/, '')

export const config = {
  supabaseUrl: trimSlash((env.VITE_SUPABASE_URL as string | undefined) ?? ''),
  supabaseAnonKey: ((env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim(),
  /** Preview-only mock mode. Never enabled in a production build. */
  mockRequested: Boolean(env.DEV) && (env.VITE_FULFILLMENT_MOCK as string | undefined) === '1',
}

export const backendConfigured = () => Boolean(config.supabaseUrl && config.supabaseAnonKey)
