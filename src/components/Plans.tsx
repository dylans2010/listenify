import { PLAN_URL } from '../assets'
import { PORTAL_HREF } from '../lib/routes'

type Plan = {
  name: string
  price: string
  summary: string
  highlights: string[]
  wide?: boolean
  featured?: boolean
}

const plans: Plan[] = [
  {
    name: 'Plus',
    price: '$1.99',
    summary: 'Enjoy ad-free listening and more personalization.',
    highlights: ['Ad-free listening', 'Additional themes & icons'],
  },
  {
    name: 'Pro',
    price: '$3.99',
    summary: 'Advanced customization and intelligent discovery.',
    highlights: ['All Plus benefits', 'Advanced StyleKit', 'Smart Shuffle & Song to Note', 'Advanced player layouts'],
  },
  {
    name: 'Premium',
    price: '$5.99',
    summary: 'Advanced audio and intelligence tools.',
    highlights: ['All Pro benefits', 'Advanced AX DJ & Sing', 'Advanced Audio Experience', 'Advanced Rewind statistics'],
    featured: true,
  },
  {
    name: 'Unlimited',
    price: '$8.99',
    summary: 'Cloud storage, backups and device sync.',
    highlights: ['All Premium benefits', 'Extended cloud storage', 'Advanced cloud backups', 'Advanced device sync'],
    wide: true,
  },
  {
    name: 'One',
    price: '$11.99',
    summary: 'Everything Listenify offers.',
    highlights: ['All Unlimited benefits', 'Exclusive themes, icons & transitions', 'Early access to eligible features', 'Priority support'],
    wide: true,
  },
]

export default function Plans() {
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
            >
              <header className="plan-head">
                <h3>Listenify {plan.name}</h3>
                <span className="plan-price">
                  {plan.price}
                  <small>/ month</small>
                </span>
              </header>
              <p className="plan-desc">{plan.summary}</p>
              <ul className="plan-list">
                {plan.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <a
                className={`button ${plan.featured ? 'button-primary' : 'button-secondary'} plan-btn`}
                href={PLAN_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Get {plan.name}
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
