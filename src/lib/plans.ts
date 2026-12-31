import { backendConfigured, config } from './config'

/**
 * Public plan catalog read from PaidKit's public schema (see the OpenTune repo,
 * PaidKit/supabase/migrations/20261230000000_paidkit_schema.sql).
 * RLS lets the anon key read only enabled, public plans and their features.
 *
 * PaidKit also serves the same catalog at GET /functions/v1/pk-api/v1/plans,
 * but that route has no browser CORS header (API-Docs.md section 2/3), so the
 * static website reads the same public tables over Supabase REST instead.
 */
export interface PublicPlan {
  id: string
  name: string
  price: string
  currency: string
  summary: string
  highlights: string[]
  maxDevices: number
}

interface PlanRow {
  id: string
  name: string
  short_description: string | null
  description: string | null
  is_free: boolean | null
  metadata: Record<string, unknown> | null
  max_devices: number | null
}

interface PlanFeatureRow {
  plan_id: string
  feature_id: string
  pk_features:
    | {
        id: string
        name: string | null
        is_enabled: boolean | null
      }
    | null
}


function formatMonthly(cents: number | null, currency: string): string {
  if (cents == null) return ''
  const code = currency || 'USD'
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(cents / 100)
  } catch {
    return `$${(cents / 100).toFixed(2)}`
  }
}

function headers(): Record<string, string> {
  return {
    apikey: config.supabaseAnonKey,
    Authorization: `Bearer ${config.supabaseAnonKey}`,
  }
}

async function rest<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${config.supabaseUrl}/rest/v1/${path}`, {
    headers: headers(),
    signal,
  })
  if (!response.ok) throw new Error(`Plan catalog request failed (${response.status})`)
  return (await response.json()) as T
}

/** Load enabled public paid plans and their features from public.pk_plans. */
export async function fetchPublicPlans(signal: AbortSignal): Promise<PublicPlan[]> {
  if (!backendConfigured()) throw new Error('Backend is not configured')

  const [planRows, featureRows] = await Promise.all([
    rest<PlanRow[]>(
      'pk_plans?select=id,name,short_description,description,is_free,metadata,max_devices' +
        '&is_public=eq.true&is_enabled=eq.true&order=display_priority.asc',
      signal,
    ),
    rest<PlanFeatureRow[]>(
      'pk_plan_features?select=plan_id,feature_id,pk_features(id,name,is_enabled)' +
        '&order=feature_id.asc',
      signal,
    ),
  ])

  const featuresByPlan = new Map<string, string[]>()
  for (const row of featureRows) {
    const feature = row.pk_features
    if (!feature || feature.is_enabled === false) continue
    const name = (feature.name ?? feature.id ?? '').trim()
    if (!name) continue
    const list = featuresByPlan.get(row.plan_id) ?? []
    list.push(name)
    featuresByPlan.set(row.plan_id, list)
  }

  const plans: PublicPlan[] = []
  for (const row of planRows) {
    if (row.is_free) continue
    const metadata = (row.metadata ?? {}) as Record<string, unknown>
    const pricing = (metadata.pricing ?? {}) as Record<string, unknown>
    const priceCents =
      typeof pricing.monthly_usd_cents === 'number' ? pricing.monthly_usd_cents : null
    const currency = typeof metadata.currency === 'string' ? metadata.currency : 'USD'
    plans.push({
      id: row.id,
      name: row.name,
      price: formatMonthly(priceCents, currency),
      currency,
      summary: row.short_description?.trim() || row.description?.trim() || '',
      highlights: featuresByPlan.get(row.id) ?? [],
      maxDevices: typeof row.max_devices === 'number' && row.max_devices > 0 ? row.max_devices : 0,
    })
  }
  return plans
}
