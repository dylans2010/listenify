import { useEffect, useState } from 'react'
import { PLAN_URL } from '../assets'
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
    description: '',
    highlights: ['Ad-free listening', 'Additional themes & icons'],
    featured: false,
    wide: false,
  },
  {
    id: 'pro',
    name: 'Listenify Pro',
    price: '$3.99',
    currency: 'USD',
    summary: 'Advanced customization and intelligent discovery.',
    description: '',
    highlights: ['All Plus benefits', 'Advanced StyleKit', 'Smart Shuffle & Song to Note', 'Advanced player layouts'],
    featured: false,
    wide: false,
  },
  {
    id: 'premium',
    name: 'Listenify Premium',
    price: '$5.99',
    currency: 'USD',
    summary: 'Advanced audio and intelligence tools.',
    description: '',
    highlights: ['All Pro benefits', 'Advanced AX DJ & Sing', 'Advanced Audio Experience', 'Advanced Rewind statistics'],
    featured: true,
    wide: false,
  },
  {
    id: 'unlimited',
    name: 'Listenify Unlimited',
    price: '$8.99',
    currency: 'USD',
    summary: 'Cloud storage, backups and device sync.',
    description: '',
    highlights: ['All Premium benefits', 'Extended cloud storage', 'Advanced cloud backups', 'Advanced device sync'],
    featured: false,
    wide: true,
  },
  {
    id: 'one',
    name: 'Listenify One',
    price: '$11.99',
    currency: 'USD',
    summary: 'Everything Listenify offers.',
    description: '',
    highlights: ['All Unlimited benefits', 'Exclusive themes, icons & transitions', 'Early access to eligible features', 'Priority support'],
    featured: false,
    wide: true,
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
    <section className="plans-section" id="plans" tabIndex={-1} aria-labelledby="plans-title">
      <div className="wrap">
        <div className="section-intro plans-intro">
          <div>
            <p className="plans-kicker">Paid plans</p>
            <h2 id="plans-title">Pick the plan that fits you.</h2>
          </div>
          <div>
            <p>
              Five plans, from ad-free listening to everything Listenify offers. Prices are in US
              dollars, per month.
            </p>
            <a
              className="button button-primary plans-cta"
              href={PLAN_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Purchase Paid Plans <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>

        <div className="plans-grid">
          {plans.map((plan) => (
            <article
              key={plan.name}
              className={`plan-card${plan.wide ? ' plan-wide' : ''}${plan.featured ? ' plan-featured' : ''}`}
              key={plan.id}
              className={`plan-card reveal${plan.wide ? ' plan-wide' : ''}${plan.featured ? ' plan-featured' : ''}`}
            >
              <header className="plan-head">
                <h3>{plan.name}</h3>
                {plan.price && (
                  <span className="plan-price">
                    {plan.price}
                    <small>/ month</small>
                  </span>
                )}
              </header>
              <p className="plan-desc">{plan.summary}</p>
              <ul className="plan-list">
                {plan.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              {plan.summary && <p className="plan-desc">{plan.summary}</p>}
              {plan.highlights.length > 0 && (
                <ul className="ticks plan-list">
                  {plan.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
              <a
                className={`button ${plan.featured ? 'button-primary' : 'button-secondary'} plan-btn`}
                href={PLAN_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Get {plan.name.replace(/^Listenify\s+/i, '')}
              </a>
            </article>
          ))}
        </div>

        <p className="plans-note">
          Billing, renewals and cancellation are handled by Patreon. Your Listenify account links to
          your Patreon membership.
        </p>

        <div className="claim-callout">
          <div>
            <h3>Already bought a paid plan?</h3>
            <p>
              Sign in, connect your Patreon membership, and claim your activation code. Then redeem
              the code in the Listenify app.
            </p>
          </div>
          <a className="button button-primary" href={PORTAL_HREF}>
            Claim Purchase Code
          </a>
        </div>
      </div>
    </section>
  )
}
