import { useEffect, useRef, useState } from 'react'
import { asset, GITHUB_URL, PLAN_URL } from '../assets'
import { HOME_HREF } from '../lib/routes'
import { backendConfigured } from '../lib/config'
import {
  formatDate,
  formatPrice,
  liveClient,
  messageForError,
  newIdempotencyKey,
  takeTempKeyFromUrl,
  type ClaimResult,
  type FulfillmentClient,
} from '../lib/fulfillment'
import './purchase-code.css'

type Busy = 'claim' | 'replace' | null

interface Notice {
  tone: 'info' | 'error' | 'success'
  text: string
}

// One automatic claim per page load, shared across React StrictMode re-runs.
const initialIdempotencyKey = newIdempotencyKey()
let pendingClaim: { cacheKey: string; promise: Promise<ClaimResult> } | null = null

function claimOnce(client: FulfillmentClient, tempKey: string): Promise<ClaimResult> {
  const cacheKey = `${client.mock ? 'mock' : 'live'}:${tempKey}:${initialIdempotencyKey}`
  if (pendingClaim?.cacheKey === cacheKey) return pendingClaim.promise
  const promise = client.claimCode(tempKey, initialIdempotencyKey)
  pendingClaim = { cacheKey, promise }
  promise.finally(() => {
    if (pendingClaim?.promise === promise) pendingClaim = null
  })
  return promise
}

export default function PurchaseCode() {
  const [client, setClient] = useState<FulfillmentClient | null>(null)
  const [tempKey, setTempKey] = useState('')
  const [booting, setBooting] = useState(true)
  const [busy, setBusy] = useState<Busy>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [claimed, setClaimed] = useState<ClaimResult | null>(null)
  const [replaceTarget, setReplaceTarget] = useState<ClaimResult | null>(null)
  const [copied, setCopied] = useState(false)
  const [mock, setMock] = useState(false)

  const codeRef = useRef<HTMLParagraphElement | null>(null)
  const startedRef = useRef(false)

  // Boot: read and remove the temporary key from the URL, then claim the code.
  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    let cancelled = false

    const boot = async () => {
      const fromUrl = takeTempKeyFromUrl()

      // Preview-only mock mode (never in production builds).
      if (import.meta.env.DEV && import.meta.env.VITE_FULFILLMENT_MOCK === '1') {
        const mockModule = await import('../lib/mock')
        if (cancelled) return
        mockModule.resetMock()
        setMock(true)
        setClient(mockModule.mockClient)
        setTempKey('preview')
        setBusy('claim')
        try {
          const result = await claimOnce(mockModule.mockClient, 'preview')
          if (!cancelled) setClaimed(result)
        } catch (error) {
          if (!cancelled) setNotice({ tone: 'error', text: messageForError(error) })
        } finally {
          if (!cancelled) setBusy(null)
        }
        setBooting(false)
        return
      }

      setClient(liveClient)
      setTempKey(fromUrl)
      if (!fromUrl) {
        setBooting(false)
        return
      }
      if (!backendConfigured()) {
        setNotice({ tone: 'error', text: messageForError({ code: 'NOT_CONFIGURED' }) })
        setBooting(false)
        return
      }

      setBusy('claim')
      try {
        const result = await claimOnce(liveClient, fromUrl)
        if (!cancelled) setClaimed(result)
      } catch (error) {
        if (cancelled) return
        const code = error instanceof Error && 'code' in error ? (error as { code?: string }).code : ''
        if (code === 'NOT_CONFIGURED') setNotice({ tone: 'error', text: messageForError(error) })
        else setNotice({ tone: 'error', text: messageForError(error) })
      } finally {
        if (!cancelled) {
          setBusy(null)
          setBooting(false)
        }
      }
    }

    void boot()
    return () => {
      cancelled = true
    }
  }, [])

  // Move focus to a newly shown code for screen reader users.
  useEffect(() => {
    if (claimed) codeRef.current?.focus()
  }, [claimed])

  const handleClaimAnother = async () => {
    if (!client || !tempKey) return
    setNotice(null)
    setBusy('claim')
    setReplaceTarget(null)
    try {
      const result = await client.claimCode(tempKey, newIdempotencyKey())
      setClaimed(result)
      setCopied(false)
    } catch (error) {
      setNotice({ tone: 'error', text: messageForError(error) })
    } finally {
      setBusy(null)
    }
  }

  const handleReplace = async () => {
    if (!client || !tempKey || !replaceTarget) return
    setNotice(null)
    setBusy('replace')
    const target = replaceTarget
    setReplaceTarget(null)
    try {
      const result = await client.replaceCode(tempKey, target.key_id, newIdempotencyKey())
      setClaimed(result)
      setCopied(false)
    } catch (error) {
      setNotice({ tone: 'error', text: messageForError(error) })
    } finally {
      setBusy(null)
    }
  }

  const handleCopy = async () => {
    if (!claimed) return
    try {
      await navigator.clipboard.writeText(claimed.code)
      setCopied(true)
    } catch {
      setCopied(false)
      setNotice({ tone: 'info', text: 'Copy did not work in this browser. Select the code and copy it manually.' })
    }
  }

  return (
    <div className="portal">
      <header className="portal-bar">
        <div className="portal-wrap portal-bar-inner">
          <a className="brand" href={HOME_HREF} aria-label="Listenify home">
            <img src={asset('icon-dark.png')} alt="" width={34} height={34} className="brand-icon" />
            <span>Listenify</span>
          </a>
          <a className="portal-back" href={HOME_HREF}>
            Back to site
          </a>
        </div>
      </header>

      {mock && (
        <div className="portal-mock" role="region" aria-label="Preview mode">
          <div className="portal-wrap portal-mock-inner">
            <strong>Preview mode.</strong> Mock data only. No real purchase, payment or code is used.
          </div>
        </div>
      )}

      <main className="portal-main">
        <div className="portal-wrap portal-wrap-narrow">
          <div className="portal-intro">
            <span className="kicker">Purchase code</span>
            <h1>Your activation code</h1>
            <p>
              Right after your Patreon purchase, open the link from your purchase confirmation. It
              holds a short-lived temporary key that shows your activation code here. No sign-in is
              needed on this page.
            </p>
          </div>

          <div className="portal-live" role="status" aria-live="polite">
            {notice && <p className={`portal-notice portal-notice-${notice.tone}`}>{notice.text}</p>}
            {busy && <p className="portal-busy">{busy === 'replace' ? 'Replacing your code…' : 'Creating your code…'}</p>}
          </div>

          {booting ? (
            <section className="portal-card" aria-busy="true">
              <p className="portal-muted">Checking your purchase link…</p>
            </section>
          ) : claimed ? (
            <section className="portal-card portal-card-code" aria-labelledby="code-title">
              <h2 id="code-title">
                {claimed.max_keys > 1
                  ? `Activation code for device ${claimed.slot} of ${claimed.max_keys}`
                  : 'Your activation code'}
              </h2>
              <p className="portal-muted">
                This code is tied to your {claimed.plan.name} plan and redeems only once. It is
                shown only once and is not stored on this website. Save it now, then activate it in
                the Listenify app.
              </p>
              <p
                className="portal-code"
                ref={codeRef}
                tabIndex={-1}
                aria-label={`Activation code ${claimed.code.split('').join(' ')}`}
              >
                {claimed.code}
              </p>
              <p className="portal-small">
                Code reference <code>{claimed.masked_key}</code>
                {' · '}
                {claimed.plan.name}
                {formatPrice(claimed.plan) ? ` · ${formatPrice(claimed.plan)}` : ''}
                {claimed.issued_at ? ` · Issued ${formatDate(claimed.issued_at)}` : ''}
              </p>
              {mock && <p className="portal-small portal-mock-note">Preview code. It is not valid in the app.</p>}

              <div className="portal-row">
                <button type="button" className="btn btn-primary" onClick={() => void handleCopy()}>
                  {copied ? 'Copied' : 'Copy code'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setReplaceTarget(claimed)}
                  disabled={busy !== null}
                >
                  Replace with a new code
                </button>
              </div>

              {replaceTarget && (
                <div className="portal-confirm" role="group" aria-label="Confirm replacement">
                  <p>
                    <strong>Replace this unused code?</strong> The code above stops working right
                    away and a new code is shown. This cannot be undone.
                  </p>
                  <div className="portal-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleReplace()}
                      disabled={busy !== null}
                    >
                      {busy === 'replace' ? 'Replacing your code…' : 'Replace code'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setReplaceTarget(null)}
                      disabled={busy !== null}
                    >
                      Keep my current code
                    </button>
                  </div>
                </div>
              )}

              {claimed.remaining_claims > 0 && (
                <div className="portal-extra">
                  <h3>Need a code for another device?</h3>
                  <p className="portal-small">
                    Your plan allows {claimed.max_keys} codes in total. Claim one more code for
                    another device. Each code redeems once.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary portal-btn"
                    onClick={() => void handleClaimAnother()}
                    disabled={busy !== null}
                  >
                    {busy === 'claim'
                      ? 'Creating your code…'
                      : `Claim code for another device (${claimed.remaining_claims} left)`}
                  </button>
                </div>
              )}

              <div className="portal-guidance">
                <h3>Redeem Code</h3>
                <ol>
                  <li>Open Listenify Settings</li>
                  <li>Make sure to create a Listenify Account</li>
                  <li>Click &quot;Activate a Plan&quot; button</li>
                  <li>Paste in the code above</li>
                  <li>Confirm and start enjoying</li>
                </ol>
                <p className="portal-small">
                  Never share this code. Listenify staff will never ask for it. Do not paste it into
                  chats, links or other websites.
                </p>
              </div>
            </section>
          ) : tempKey && backendConfigured() && !notice ? (
            <section className="portal-card" aria-busy="true">
              <p className="portal-muted">Creating your activation code…</p>
            </section>
          ) : notice ? (
            <section className="portal-card" aria-labelledby="error-title">
              <h2 id="error-title">We could not show your code</h2>
              <p className="portal-muted">
                The purchase link may be expired, already used, or invalid. Open a fresh link from
                your purchase confirmation. If it still does not work, get help on GitHub.
              </p>
              <div className="portal-row">
                <a
                  className="btn btn-primary"
                  href={PLAN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View plans on Patreon
                </a>
                <a
                  className="btn btn-ghost"
                  href={`${GITHUB_URL}/issues`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Get help
                </a>
              </div>
            </section>
          ) : (
            <section className="portal-card" aria-labelledby="no-key-title">
              <h2 id="no-key-title">Open your purchase link</h2>
              <p className="portal-muted">
                No temporary key was found in this link. Buy a paid plan on Patreon, then open the
                purchase link you receive. The link opens this page with a temporary key and shows
                your activation code right away.
              </p>
              <a
                className="btn btn-primary portal-btn"
                href={PLAN_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Purchase Paid Plans
              </a>
              <ol className="portal-steps-mini">
                <li>Buy a paid plan on Patreon.</li>
                <li>Open the link from your purchase confirmation.</li>
                <li>Copy the activation code shown on this page.</li>
                <li>Redeem it in Listenify Settings under Activate a Plan.</li>
              </ol>
              <p className="portal-small">
                A free Patreon follow is not a purchase. Codes are only issued for a paid plan.
              </p>
            </section>
          )}

          <p className="portal-small portal-footnote">
            Billing, renewals and cancellation happen on Patreon. Questions?{' '}
            <a href={`${GITHUB_URL}/issues`} target="_blank" rel="noopener noreferrer">
              Get help on GitHub
            </a>
            .
          </p>
        </div>
      </main>
    </div>
  )
}
