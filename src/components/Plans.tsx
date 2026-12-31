import { useEffect, useState } from 'react'
import { PLAN_URL, RELEASES_URL } from '../assets'
import { backendConfigured } from '../lib/config'
import { fetchPublicPlans, type PublicPlan } from '../lib/plans'
import { PORTAL_HREF } from '../lib/routes'

/** Bundled copy, shown until the database catalog loads or when it is unreachable. */
const fallbackPlans: PublicPlan[] = [
  {
    id: 'plus',
    name: 'Listenify Plus',
    price: '$1.99',
    currency: 'USD',
    summary: 'Enjoy ad-free listening and more personalization.',
    highlights: ['Ad-free listening', 'Additional themes & icons'],
    maxDevices: 1,
  },
  {
    id: 'pro',
    name: 'Listenify Pro',
    price: '$3.99',
    currency: 'USD',
    summary: 'Advanced customization and intelligent discovery.',
    highlights: ['All Plus benefits', 'Advanced StyleKit', 'Smart Shuffle & Song to Note', 'Advanced player layouts'],
    maxDevices: 1,
  },
  {
    id: 'premium',
    name: 'Listenify Premium',
    price: '$5.99',
    currency: 'USD',
    summary: 'Advanced audio and intelligence tools.',
    highlights: ['All Pro benefits', 'Advanced AX DJ & Sing', 'Advanced Audio Experience', 'Advanced Rewind statistics'],
    maxDevices: 2,
  },
  {
    id: 'unlimited',
    name: 'Listenify Unlimited',
    price: '$8.99',
    currency: 'USD',
    summary: 'Cloud storage, backups and device sync.',
    highlights: ['All Premium benefits', 'Extended cloud storage', 'Advanced cloud backups', 'Advanced device sync'],
    maxDevices: 5,
  },
  {
    id: 'one',
    name: 'Listenify One',
    price: '$11.99',
    currency: 'USD',
    summary: 'Everything Listenify offers.',
    highlights: ['All Unlimited benefits', 'Exclusive themes, icons & transitions', 'Early access to eligible features', 'Priority support'],
    maxDevices: 10,
  },
]

export default function Plans() {
  const [plans, setPlans] = useState<PublicPlan[]>(fallbackPlans)

  useEffect(() => {
    if (!backendConfigured()) return
    const controller = new AbortController()
    fetchPublicPlans(controller.signal)
      .then((loaded) => {
        if (loaded.length > 0) setPlans(loaded)
      })
      .catch(() => {
        // Keep the bundled plans when the catalog cannot be loaded.
      })
    return () => controller.abort()
  }, [])

  return (
    <section className="section plans-section" id="plans" tabIndex={-1} aria-labelledby="plans-title">
      <div className="wrap">
        <header className="plans-heading">
          <div className="section-heading">
            <h2 id="plans-title">Compare memberships.</h2>
            <p>Monthly prices and device limits from the Listenify plan catalog.</p>
          </div>
          <a className="btn btn-ghost" href={PLAN_URL}>View plans on Patreon <span aria-hidden="true">↗</span></a>
        </header>
        <div className="plans-list">
          {plans.map((plan) => (
            <article key={plan.id} className="plan-row" aria-labelledby={`plan-${plan.id}`}>
              <h3 id={`plan-${plan.id}`}>{plan.name}</h3>
              <div>
                {plan.summary && <p>{plan.summary}</p>}
                {plan.highlights.length > 0 && (
                  <details>
                    <summary>Included features</summary>
                    <ul>{plan.highlights.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
                  </details>
                )}
              </div>
              <p className="plan-devices">{plan.maxDevices > 0 && (
                <>Up to {plan.maxDevices} {plan.maxDevices === 1 ? 'device' : 'devices'}</>
              )}</p>
              {plan.price && <p className="plan-price">{plan.price} <small>{plan.currency} / mo</small></p>}
            </article>
          ))}
        </div>
        <p className="plans-note">
          Patreon handles billing and cancellation. Check plan availability before purchasing.
          {' '}Paid Plans were off in the <a href={`${RELEASES_URL}/tag/v3.0`}>Listenify 3.0 release</a>.
        </p>
        <div className="claim-callout">
          <div>
            <h3>Already have a purchase link?</h3>
            <p>Open the link from your confirmation to get the activation code for your plan.</p>
          </div>
          <a className="btn btn-primary" href={PORTAL_HREF}>Purchase-code portal</a>
        </div>
      </div>
    </section>
  )
}
