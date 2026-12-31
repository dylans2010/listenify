/**
 * Public website configuration. Only client-safe values live here.
 * Never put a service_role key, Patreon secret or signing secret in the website.
 */
const trimSlash = (value: string) => value.replace(/\/+$/, '')

export const config = {
  supabaseUrl: trimSlash((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? ''),
  supabaseAnonKey: ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim(),
}

export const backendConfigured = () => Boolean(config.supabaseUrl && config.supabaseAnonKey)

// Live requests are opt-in for one approved HTTPS origin. GitHub Pages serves
// public instructions, even if public catalog configuration is present there.
export function fulfillmentConfigured(): boolean {
  const { origin, hostname, protocol } = window.location
  const approvedOrigin = (import.meta.env.VITE_FULFILLMENT_ORIGIN as string | undefined)?.trim()
  return backendConfigured() && protocol === 'https:' &&
    hostname !== 'github.io' && !hostname.endsWith('.github.io') && origin === approvedOrigin
}
