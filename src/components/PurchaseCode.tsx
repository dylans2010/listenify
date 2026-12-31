import { useEffect, useRef, useState } from 'react'
import { GITHUB_URL, PLAN_URL } from '../assets'
import { HOME_HREF } from '../lib/routes'
import { fulfillmentConfigured } from '../lib/config'
import {
  formatDate, formatPrice, liveClient, messageForError, newIdempotencyKey,
  type ClaimResult, type FulfillmentClient,
} from '../lib/fulfillment'
import Brand from './Brand'
import Symbol from './Symbol'
import './purchase-code.css'

type Busy = 'claim' | 'replace'
type ClaimSession = { client: FulfillmentClient; tempKey: string }
type InitialState = { session?: ClaimSession; result?: ClaimResult; error?: string }

async function openPurchaseLink(tempKey: string): Promise<InitialState> {
  let session = { client: liveClient, tempKey }
  try {
    if (import.meta.env.DEV && import.meta.env.VITE_FULFILLMENT_MOCK === '1') {
      const { mockClient, resetMock } = await import('../lib/mock')
      resetMock()
      session = { client: mockClient, tempKey: 'preview' }
    }
    if (!session.tempKey) return {}
    if (!session.client.mock && !fulfillmentConfigured()) {
      return { error: 'Online code claiming is currently unavailable. Check your purchase confirmation for help.' }
    }
    const result = await session.client.claimCode(session.tempKey, newIdempotencyKey())
    return { session, result }
  } catch (error) {
    return { error: messageForError(error) }
  }
}

export default function PurchaseCode({ initialTempKey }: { initialTempKey: string }) {
  const [session, setSession] = useState<ClaimSession>()
  const [booting, setBooting] = useState(true)
  const [busy, setBusy] = useState<Busy>()
  const [notice, setNotice] = useState('')
  const [claimed, setClaimed] = useState<ClaimResult>()
  const [replaceTarget, setReplaceTarget] = useState<ClaimResult>()
  const [copied, setCopied] = useState(false)
  const opening = useRef<Promise<InitialState> | null>(null)
  const codeRef = useRef<HTMLParagraphElement>(null)
  const replaceRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const inFlight = useRef(false)
  const mock = import.meta.env.DEV && import.meta.env.VITE_FULFILLMENT_MOCK === '1'

  useEffect(() => {
    // StrictMode can re-run the effect. Subscribe again without claiming twice.
    opening.current ??= openPurchaseLink(initialTempKey)
    let active = true
    void opening.current.then(({ session, result, error }) => {
      if (!active) return
      setSession(session)
      setClaimed(result)
      setNotice(error ?? '')
      setBooting(false)
    })
    return () => { active = false }
  }, [initialTempKey])

  useEffect(() => {
    if (claimed) codeRef.current?.focus({ preventScroll: true })
  }, [claimed])

  useEffect(() => {
    if (replaceTarget) confirmRef.current?.focus()
  }, [replaceTarget])

  async function exchange(mode: Busy, target?: ClaimResult) {
    if (!session || inFlight.current) return
    inFlight.current = true
    setBusy(mode)
    setNotice('')
    const idempotencyKey = newIdempotencyKey()
    try {
      const result = target
        ? await session.client.replaceCode(session.tempKey, target.key_id, idempotencyKey)
        : await session.client.claimCode(session.tempKey, idempotencyKey)
      setClaimed(result)
      setCopied(false)
    } catch (error) {
      setNotice(messageForError(error))
    } finally {
      setReplaceTarget(undefined)
      setBusy(undefined)
      inFlight.current = false
    }
  }

  async function copyCode() {
    if (!claimed) return
    try {
      await navigator.clipboard.writeText(claimed.code)
      setCopied(true)
    } catch {
      setNotice('Copy did not work in this browser. Select the code and copy it manually.')
    }
  }

  function cancelReplace() {
    setReplaceTarget(undefined)
    replaceRef.current?.focus()
  }

  return (
    <div className="portal">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="wrap header-inner">
          <Brand href={HOME_HREF} />
          <a className="text-link portal-back" href={HOME_HREF}>Back to site</a>
        </div>
      </header>

      <main className="wrap portal-main" id="main" tabIndex={-1}>
        <header className="portal-intro">
          <span className="portal-symbol"><Symbol name="key" size={27} /></span>
          <h1>Claim your purchase code.</h1>
          <p>Open the link from your purchase confirmation to get the code you’ll redeem in Listenify.</p>
        </header>

        {mock && <p className="portal-mock" role="note">Development preview. Codes shown here are for testing.</p>}
        {busy && <p className="portal-notice" role="status">{busy === 'replace' ? 'Replacing your code…' : 'Creating your code…'}</p>}

        <div className="portal-layout">
          <section className="portal-card" aria-labelledby="claim-title" aria-busy={booting || Boolean(busy)}>
            {booting ? (
              <>
                <h2 id="claim-title">Checking your purchase link</h2>
                <p role="status">Creating your activation code…</p>
              </>
            ) : claimed ? (
              <>
                <h2 id="claim-title">{claimed.max_keys > 1
                  ? `Activation code for device ${claimed.slot} of ${claimed.max_keys}`
                  : 'Your activation code'}</h2>
                <p>This code is for {claimed.plan.name}. Save it now. It can be redeemed once and is shown only on this visit.</p>
                <p className="portal-code" ref={codeRef} tabIndex={-1}
                  aria-label={`Activation code ${claimed.code.split('').join(' ')}`}>{claimed.code}</p>
                <dl className="code-facts">
                  <div><dt>Reference</dt><dd><code>{claimed.masked_key}</code></dd></div>
                  {formatPrice(claimed.plan) && <div><dt>Plan price</dt><dd>{formatPrice(claimed.plan)}</dd></div>}
                  {claimed.issued_at && <div><dt>Issued</dt><dd>{formatDate(claimed.issued_at)}</dd></div>}
                </dl>
                <div className="portal-row">
                  <button type="button" className="btn btn-primary" onClick={() => void copyCode()}>{copied ? 'Copied' : 'Copy code'}</button>
                  <button type="button" className="btn btn-ghost" ref={replaceRef} onClick={() => setReplaceTarget(claimed)} disabled={Boolean(busy)}>
                    Replace with a new code
                  </button>
                </div>
                {copied && <span className="sr-only" role="status">Code copied to clipboard.</span>}
                {replaceTarget && (
                  <div className="portal-confirm" role="group" aria-labelledby="replace-title" onKeyDown={(event) => {
                    if (event.key === 'Escape' && !busy) cancelReplace()
                  }}>
                    <h3 id="replace-title">Replace this unused code?</h3>
                    <p>The existing code stops working when a new one is issued.</p>
                    <div className="portal-row">
                      <button type="button" className="btn btn-primary" onClick={() => void exchange('replace', replaceTarget)} disabled={Boolean(busy)}>Replace code</button>
                      <button type="button" className="btn btn-ghost" ref={confirmRef} onClick={cancelReplace} disabled={Boolean(busy)}>Keep my current code</button>
                    </div>
                  </div>
                )}
                {claimed.remaining_claims > 0 && (
                  <div className="portal-extra">
                    <h3>Another device</h3>
                    <p>Your plan allows {claimed.max_keys} codes. Save the current code before claiming the next one.</p>
                    <button type="button" className="btn btn-ghost" onClick={() => void exchange('claim')} disabled={Boolean(busy)}>
                      Claim code for another device ({claimed.remaining_claims} left)
                    </button>
                  </div>
                )}
                {notice && <p className="portal-notice" role="alert">{notice}</p>}
              </>
            ) : (
              <>
                <h2 id="claim-title">{notice ? 'We could not show your code' : 'Open your purchase link'}</h2>
                {notice ? <p role="alert">{notice}</p> : <p>Use the original link from your confirmation. It contains the temporary key the portal needs to check your purchase.</p>}
                <div className="portal-row">
                  <a className="btn btn-primary" href={`${GITHUB_URL}/issues`}>Get help</a>
                  <a className="btn btn-ghost" href={PLAN_URL}>Plans on Patreon <Symbol name="external" size={15} /></a>
                </div>
              </>
            )}
          </section>

          <aside className="portal-card portal-guide" aria-labelledby="guide-title">
            <h2 id="guide-title">Redeem in Listenify</h2>
            <ol>
              <li>Open Listenify Settings and sign in or create a Listenify account.</li>
              <li>Choose <strong>Activate a Plan</strong>.</li>
              <li>Paste the activation code and confirm.</li>
            </ol>
            <p>Keep the code private. The first account to redeem it receives the activation.</p>
          </aside>
        </div>

        <footer className="portal-footnote">
          <p>Patreon handles billing, renewals and cancellation.</p>
          <a href={`${HOME_HREF}#plans`}>Compare plans on Listenify</a>
        </footer>
      </main>
    </div>
  )
}
