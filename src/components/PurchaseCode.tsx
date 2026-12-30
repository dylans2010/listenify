import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { asset, GITHUB_URL, PLAN_URL } from '../assets'
import { HOME_HREF } from '../lib/routes'
import { authConfigured, backendConfigured } from '../lib/config'
import {
  AuthFlowError,
  clearSession,
  displayAccount,
  liveAuth,
  maskAccountId,
  type PortalAuth,
  type PortalSession,
} from '../lib/auth'
import {
  formatDate,
  formatPrice,
  liveClient,
  messageForError,
  newIdempotencyKey,
  type ClaimResult,
  type EntitlementInfo,
  type FulfillmentClient,
  type FulfillmentKeyInfo,
  type FulfillmentStatus,
  type PlanInfo,
} from '../lib/fulfillment'
import './purchase-code.css'

type Busy = 'status' | 'connect' | 'refresh' | 'claim' | 'replace' | 'disconnect' | null

interface Notice {
  tone: 'info' | 'error' | 'success'
  text: string
}

const NON_PATREON_SOURCES = new Set(['license', 'admin_grant', 'promotion', 'migration'])

function sourceLabel(source: string): string {
  switch (source) {
    case 'license':
      return 'Activation key'
    case 'admin_grant':
      return 'Administrator grant'
    case 'promotion':
      return 'Promotion'
    case 'migration':
      return 'Migrated membership'
    case 'patreon':
      return 'Patreon membership'
    default:
      return source
  }
}

export default function PurchaseCode() {
  const [auth, setAuth] = useState<PortalAuth | null>(null)
  const [client, setClient] = useState<FulfillmentClient | null>(null)
  const [session, setSession] = useState<PortalSession | null>(null)
  const [boosting, setBoosting] = useState(true)
  const [status, setStatus] = useState<FulfillmentStatus | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [claimed, setClaimed] = useState<ClaimResult | null>(null)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [replaceTarget, setReplaceTarget] = useState<FulfillmentKeyInfo | null>(null)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [copied, setCopied] = useState(false)
  const [mockScenario, setMockScenario] = useState<string>('eligible')
  const [mockScenarioOptions, setMockScenarioOptions] = useState<Array<{ id: string; label: string }>>([])
  const [mockSwitch, setMockSwitch] = useState<((id: string) => void) | null>(null)

  const idempotencyRef = useRef<string | null>(null)
  const codeRef = useRef<HTMLParagraphElement | null>(null)

  const mock = Boolean(client?.mock)

  const clearTransient = useCallback(() => {
    setClaimed(null)
    setStatus(null)
    setConfirmReplace(false)
    setReplaceTarget(null)
    setConfirmDisconnect(false)
    setCopied(false)
    idempotencyRef.current = null
  }, [])

  const loadStatus = useCallback(
    async (activeClient: FulfillmentClient, activeSession: PortalSession, mode: Busy = 'status') => {
      setBusy(mode)
      try {
        const next = await activeClient.getStatus(activeSession)
        setStatus(next)
        return next
      } catch (error) {
        if (error instanceof Error && 'code' in error && (error as { code?: string }).code === 'AUTHENTICATION_REQUIRED') {
          clearSession()
          clearTransient()
          setSession(null)
          setNotice({ tone: 'error', text: 'Your session has expired. Sign in again to continue.' })
        } else {
          setNotice({ tone: 'error', text: messageForError(error) })
        }
        return null
      } finally {
        setBusy(null)
      }
    },
    [clearTransient],
  )

  // Boot: preview mock or live Auth0 session + OAuth return handling.
  useEffect(() => {
    let cancelled = false

    const boot = async () => {
      const params = new URLSearchParams(window.location.search)
      const patreonResult = params.get('patreon')
      const patreonReason = params.get('reason')
      if (patreonResult || patreonReason) {
        params.delete('patreon')
        params.delete('reason')
        const query = params.toString()
        window.history.replaceState(
          {},
          document.title,
          `${window.location.pathname}${query ? `?${query}` : ''}`,
        )
      }

      // Preview-only mock mode (never in production builds).
      if (import.meta.env.DEV && import.meta.env.VITE_FULFILLMENT_MOCK === '1') {
        const mockModule = await import('../lib/mock')
        if (cancelled) return
        const activeAuth: PortalAuth = mockModule.mockAuth
        const activeClient: FulfillmentClient = mockModule.mockClient
        setAuth(activeAuth)
        setClient(activeClient)
        setMockScenario(mockModule.getMockScenario())
        setMockScenarioOptions(mockModule.MOCK_SCENARIOS)
        setMockSwitch(() => (id: string) => {
          mockModule.setMockScenario(id as Parameters<typeof mockModule.setMockScenario>[0])
          setMockScenario(id)
        })
        setSession(mockModule.mockSession)
        setBoosting(false)
        const next = await activeClient.getStatus(mockModule.mockSession)
        if (!cancelled) setStatus(next)
        return
      }

      const activeAuth = liveAuth
      const activeClient = liveClient
      setAuth(activeAuth)
      setClient(activeClient)

      let authNotice: Notice | null = null
      try {
        await activeAuth.completeSignIn()
      } catch (error) {
        if (error instanceof AuthFlowError) authNotice = { tone: 'error', text: error.message }
        else authNotice = { tone: 'error', text: 'Sign-in could not be completed. Try again.' }
      }
      if (cancelled) return

      if (patreonResult === 'error') {
        const reason = patreonReason ? ` (${patreonReason.replace(/_/g, ' ')})` : ''
        authNotice = { tone: 'error', text: `Patreon linking did not finish${reason}. Try connecting again.` }
      } else if (patreonResult === 'connected_pending') {
        authNotice = { tone: 'info', text: 'Patreon is connected. Verification is still pending. Check again in a moment.' }
      } else if (patreonResult === 'connected' || patreonResult === 'cancelled') {
        authNotice = patreonResult === 'cancelled' ? { tone: 'info', text: 'Patreon linking was cancelled.' } : null
      }
      if (authNotice) setNotice(authNotice)

      const current = activeAuth.session()
      setSession(current)
      setBoosting(false)
      if (current && (authConfigured() || authNotice)) {
        await loadStatus(activeClient, current)
      }
    }

    void boot()
    return () => {
      cancelled = true
    }
  }, [loadStatus])

  // Clear plaintext code when the page is hidden for a long time or unloaded.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') setClaimed(null)
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])

  // Move focus to a newly shown code for screen reader users.
  useEffect(() => {
    if (claimed) codeRef.current?.focus()
  }, [claimed])

  const handleSignIn = async () => {
    if (!auth) return
    setNotice(null)
    try {
      await auth.signIn()
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof Error ? error.message : 'Sign-in is not available.' })
    }
  }

  const handleSignOut = async () => {
    if (!auth) return
    clearTransient()
    setNotice(null)
    if (mock) {
      setSession(null)
      return
    }
    await auth.signOut()
    setSession(null)
  }

  const handleSwitch = async () => {
    if (!auth) return
    clearTransient()
    setNotice(null)
    if (mock) return
    try {
      await auth.switchAccount()
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof Error ? error.message : 'Could not switch account.' })
    }
  }

  const handleConnect = async () => {
    if (!client || !session) return
    setNotice(null)
    setBusy('connect')
    try {
      const result = await client.startPatreonConnect(session)
      if (result.completed) {
        await loadStatus(client, session)
        return
      }
      if (result.authorize_url) {
        window.location.assign(result.authorize_url)
        return
      }
      setNotice({ tone: 'error', text: 'Could not start Patreon linking. Try again.' })
    } catch (error) {
      setNotice({ tone: 'error', text: messageForError(error) })
    } finally {
      setBusy(null)
    }
  }

  const handleRefresh = async () => {
    if (!client || !session) return
    setNotice(null)
    setBusy('refresh')
    try {
      const next = await client.refreshMembership(session)
      setStatus(next)
    } catch (error) {
      if (error instanceof Error && 'code' in error && (error as { code?: string }).code === 'AUTHENTICATION_REQUIRED') {
        clearSession()
        clearTransient()
        setSession(null)
        setNotice({ tone: 'error', text: 'Your session has expired. Sign in again to continue.' })
      } else {
        setNotice({ tone: 'error', text: messageForError(error) })
      }
    } finally {
      setBusy(null)
    }
  }

  const handleClaim = async () => {
    if (!client || !session) return
    setNotice(null)
    setBusy('claim')
    if (!idempotencyRef.current) idempotencyRef.current = newIdempotencyKey()
    try {
      const result = await client.claimCode(session, idempotencyRef.current)
      idempotencyRef.current = null
      setClaimed(result)
      setCopied(false)
      await loadStatus(client, session)
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? (error as { code?: string }).code : ''
      if (code === 'ALREADY_ISSUED' || code === 'ALREADY_REDEEMED') {
        idempotencyRef.current = null
        await loadStatus(client, session)
      }
      setNotice({ tone: 'error', text: messageForError(error) })
    } finally {
      setBusy(null)
    }
  }

  const handleReplace = async (keyId: string) => {
    if (!client || !session) return
    setNotice(null)
    setBusy('replace')
    setConfirmReplace(false)
    setReplaceTarget(null)
    if (!idempotencyRef.current) idempotencyRef.current = newIdempotencyKey()
    try {
      const result = await client.replaceCode(session, keyId, idempotencyRef.current)
      idempotencyRef.current = null
      setClaimed(result)
      setCopied(false)
      await loadStatus(client, session)
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? (error as { code?: string }).code : ''
      if (code === 'ALREADY_REDEEMED' || code === 'NO_ELIGIBLE_PLAN') {
        idempotencyRef.current = null
        await loadStatus(client, session)
      }
      setNotice({ tone: 'error', text: messageForError(error) })
    } finally {
      setBusy(null)
    }
  }

  const handleDisconnect = async () => {
    if (!client || !session) return
    setNotice(null)
    setBusy('disconnect')
    setConfirmDisconnect(false)
    try {
      const next = await client.disconnectPatreon(session)
      setStatus(next)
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

  const handleMockScenario = async (id: string) => {
    if (!mockSwitch || !client || !session) return
    clearTransient()
    setNotice(null)
    mockSwitch(id)
    await loadStatus(client, session)
  }

  const independentGrants = useMemo(
    () =>
      (status?.entitlements ?? []).filter(
        (item): item is EntitlementInfo => item.active && NON_PATREON_SOURCES.has(item.source),
      ),
    [status],
  )

  const membershipPlan = status?.membership?.plan ?? null
  const fulfillment = status?.fulfillment
  const state = fulfillment?.state
  const keys = fulfillment?.keys ?? []
  const maxKeys = fulfillment?.max_keys ?? 1
  const remainingClaims = fulfillment?.remaining_claims ?? 0

  const displayState = (() => {
    if (!status) return null
    const patreonStatus = status.patreon.status
    if (claimed) return 'claimed'
    if (state === 'redeemed') return 'redeemed'
    if (state === 'eligible') return 'eligible'
    if (state === 'issued') return 'issued'
    if (state === 'awaiting_link' || patreonStatus === 'not_connected') return 'not_connected'
    if (state === 'awaiting_verification') return 'pending'
    if (patreonStatus === 'reauthorization_required') return 'reauth'
    if (state === 'retryable_error' || patreonStatus === 'error') return 'retryable'
    if (patreonStatus === 'unknown_tier') return 'unknown_tier'
    if (patreonStatus === 'declined') return 'declined'
    if (patreonStatus === 'free_member') return 'free_member'
    if (patreonStatus === 'no_membership' || patreonStatus === 'cancelled') return 'no_membership'
    if (state === 'ineligible' || state === 'terminal_error') return 'ineligible'
    return 'ineligible'
  })()

  const busyLabel: Record<Exclude<Busy, null>, string> = {
    status: 'Checking status…',
    connect: 'Opening Patreon…',
    refresh: 'Verifying membership…',
    claim: 'Creating your code…',
    replace: 'Replacing your code…',
    disconnect: 'Disconnecting Patreon…',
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
            <strong>Preview mode.</strong> Mock data only. No real account, payment or code is used.
            <label className="portal-mock-select">
              <span>Scenario</span>
              <select
                value={mockScenario}
                onChange={(event) => void handleMockScenario(event.target.value)}
                aria-label="Preview scenario"
              >
                {mockScenarioOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      <main className="portal-main">
        <div className="portal-wrap portal-wrap-narrow">
          <div className="portal-intro">
            <span className="kicker">Purchase code</span>
            <h1>Claim your purchase code</h1>
            <p>
              Bought a paid plan on Patreon? Sign in to your Listenify account, connect your Patreon
              membership, and claim one activation code to redeem in the Listenify app.
            </p>
          </div>

          <div className="portal-live" role="status" aria-live="polite">
            {notice && (
              <p className={`portal-notice portal-notice-${notice.tone}`}>{notice.text}</p>
            )}
            {busy && !claimed && <p className="portal-busy">{busyLabel[busy]}</p>}
          </div>

          {boosting ? (
            <section className="portal-card" aria-busy="true">
              <p className="portal-muted">Loading your claim page…</p>
            </section>
          ) : !session ? (
            <section className="portal-card" aria-labelledby="signin-title">
              <h2 id="signin-title">Sign in to Listenify</h2>
              <p className="portal-muted">
                Use the same Listenify account you use in the app. Signing in does not charge you or
                change your membership.
              </p>
              {mock || (authConfigured() && backendConfigured()) ? (
                <button
                  type="button"
                  className="btn btn-primary portal-btn"
                  onClick={() => void handleSignIn()}
                >
                  Sign in to Listenify
                </button>
              ) : (
                <div className="portal-callout">
                  <h3>Sign-in is not set up on this site yet</h3>
                  <p>
                    The claim portal needs the public Auth0 web and Supabase configuration before
                    it can sign you in. Until then, see the setup notes in the website README.
                  </p>
                </div>
              )}
              <ol className="portal-steps-mini">
                <li>Sign in with your Listenify account.</li>
                <li>Connect Patreon and verify your paid membership.</li>
                <li>Claim your unique activation code.</li>
                <li>Redeem the code in the Listenify app.</li>
              </ol>
              <p className="portal-small">
                A free Patreon follow or connection is not a purchase. Codes are only issued for an
                eligible paid membership.
              </p>
            </section>
          ) : !status && !busy ? (
            <section className="portal-card">
              <p className="portal-muted">We could not load your claim status yet.</p>
              <button
                type="button"
                className="btn btn-ghost portal-btn"
                onClick={() => client && void loadStatus(client, session)}
              >
                Try again
              </button>
            </section>
          ) : !status || !fulfillment ? (
            <section className="portal-card" aria-busy="true">
              <p className="portal-muted">Checking your membership…</p>
            </section>
          ) : (
            <>
              <section className="portal-account" aria-label="Account">
                <div>
                  <span className="portal-label">Signed in as</span>
                  <strong>{displayAccount(session)}</strong>
                  <span className="portal-account-id">Account {maskAccountId(status.account.id)}</span>
                </div>
                <div className="portal-account-actions">
                  <button
                    type="button"
                    className="portal-link"
                    onClick={() => void handleSwitch()}
                    disabled={mock}
                    title={mock ? 'Not available in preview mode' : undefined}
                  >
                    Switch account
                  </button>
                  <button type="button" className="portal-link" onClick={() => void handleSignOut()}>
                    Sign out
                  </button>
                </div>
              </section>

              {claimed && (
                <CodeReveal
                  codeRef={codeRef}
                  claimed={claimed}
                  copied={copied}
                  onCopy={() => void handleCopy()}
                  onReplace={() => {
                    setReplaceTarget({
                      id: claimed.key_id,
                      slot: claimed.slot,
                      masked_key: claimed.masked_key,
                      state: 'unused',
                      issued_at: claimed.issued_at,
                      redeemed_at: null,
                    })
                    setClaimed(null)
                    setConfirmReplace(true)
                  }}
                  canReplace
                  mock={mock}
                />
              )}

              {!claimed && displayState === 'not_connected' && (
                <section className="portal-card" aria-labelledby="connect-title">
                  <h2 id="connect-title">Connect Patreon</h2>
                  <p className="portal-muted">
                    Your Listenify account is not linked to Patreon yet. Connect the Patreon account
                    that holds your paid membership.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary portal-btn"
                    onClick={() => void handleConnect()}
                    disabled={busy !== null}
                  >
                    {busy === 'connect' ? 'Opening Patreon…' : 'Connect Patreon'}
                  </button>
                  <p className="portal-small">
                    You will approve read-only access on Patreon, then return here. Only one Patreon
                    account can link to one Listenify account.
                  </p>
                </section>
              )}

              {!claimed && displayState === 'pending' && (
                <section className="portal-card" aria-labelledby="pending-title">
                  <h2 id="pending-title">Verification in progress</h2>
                  <p className="portal-muted">
                    Patreon is connected. We are waiting for your membership to be verified. This
                    can take a moment after payment.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary portal-btn"
                    onClick={() => void handleRefresh()}
                    disabled={busy !== null}
                  >
                    {busy === 'refresh' ? 'Verifying membership…' : 'Verify membership now'}
                  </button>
                </section>
              )}

              {!claimed && displayState === 'reauth' && (
                <section className="portal-card" aria-labelledby="reauth-title">
                  <h2 id="reauth-title">Reconnect Patreon</h2>
                  <p className="portal-muted">
                    Patreon needs you to approve access again before we can check your membership.
                  </p>
                  <div className="portal-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleConnect()}
                      disabled={busy !== null}
                    >
                      Reconnect Patreon
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setConfirmDisconnect(true)}
                      disabled={busy !== null}
                    >
                      Disconnect Patreon
                    </button>
                  </div>
                </section>
              )}

              {!claimed && displayState === 'retryable' && (
                <section className="portal-card" aria-labelledby="retry-title">
                  <h2 id="retry-title">We could not verify your membership right now</h2>
                  <p className="portal-muted">
                    This is usually temporary. Try again in a moment. Your existing access is not
                    removed.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary portal-btn"
                    onClick={() => void handleRefresh()}
                    disabled={busy !== null}
                  >
                    {busy === 'refresh' ? 'Verifying membership…' : 'Check again'}
                  </button>
                </section>
              )}

              {!claimed && displayState === 'eligible' && (
                <section className="portal-card portal-card-highlight" aria-labelledby="eligible-title">
                  <h2 id="eligible-title">Your membership is ready</h2>
                  <MembershipSummary plan={membershipPlan} status={status} />
                  <p className="portal-muted">
                    Your code is tied to this account and this plan, and can be redeemed only once.
                    It is shown only once, so keep it somewhere safe until you redeem it in
                    Listenify.
                  </p>
                  {maxKeys > 1 && (
                    <p className="portal-muted">
                      Your plan includes up to <strong>{maxKeys} codes</strong>: one for your primary
                      device and extra codes so you can activate other devices. Each code redeems
                      once.
                    </p>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary portal-btn"
                    onClick={() => void handleClaim()}
                    disabled={busy !== null || !fulfillment.can_claim}
                  >
                    {busy === 'claim' ? 'Creating your code…' : 'Claim Purchase Code'}
                  </button>
                </section>
              )}

              {!claimed && displayState === 'issued' && (
                <section className="portal-card portal-card-highlight" aria-labelledby="issued-title">
                  <h2 id="issued-title">
                    {keys.length > 0 ? 'Your activation codes' : 'A code was already issued'}
                  </h2>
                  <p className="portal-muted">
                    {keys.length > 0
                      ? 'These codes were issued earlier and cannot be shown again. For your privacy, only masked references are kept.'
                      : 'Your code was issued earlier and cannot be shown again. For your privacy, only a masked reference is kept.'}
                  </p>

                  {keys.length > 0 ? (
                    <KeysList
                      keys={keys}
                      maxKeys={maxKeys}
                      busy={busy !== null}
                      onReplace={(key) => {
                        setReplaceTarget(key)
                        setConfirmReplace(true)
                      }}
                    />
                  ) : (
                    <dl className="portal-facts">
                      {fulfillment.masked_key && (
                        <>
                          <dt>Code</dt>
                          <dd>
                            <code>{fulfillment.masked_key}</code>
                          </dd>
                        </>
                      )}
                      {fulfillment.issued_at && (
                        <>
                          <dt>Issued</dt>
                          <dd>{formatDate(fulfillment.issued_at)}</dd>
                        </>
                      )}
                    </dl>
                  )}

                  {confirmReplace && replaceTarget ? (
                    <div className="portal-confirm" role="group" aria-label="Confirm replacement">
                      <p>
                        <strong>
                          Replace the unused code for device {replaceTarget.slot}?
                        </strong>{' '}
                        The earlier unused code stops working right away. A code that was already
                        redeemed is never cancelled. This cannot be undone.
                      </p>
                      <div className="portal-row">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => void handleReplace(replaceTarget.id)}
                          disabled={busy !== null}
                          autoFocus
                        >
                          {busy === 'replace' ? 'Replacing your code…' : 'Replace unused code'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => {
                            setConfirmReplace(false)
                            setReplaceTarget(null)
                          }}
                          disabled={busy !== null}
                        >
                          Keep my current code
                        </button>
                      </div>
                    </div>
                  ) : (
                    keys.length === 0 && (
                      <button
                        type="button"
                        className="btn btn-primary portal-btn portal-gap"
                        onClick={() => {
                          setReplaceTarget({
                            id: fulfillment.record_id ?? '',
                            slot: 1,
                            masked_key: fulfillment.masked_key ?? '',
                            state: 'unused',
                            issued_at: fulfillment.issued_at ?? '',
                            redeemed_at: null,
                          })
                          setConfirmReplace(true)
                        }}
                        disabled={busy !== null || !fulfillment.can_replace}
                      >
                        Replace Unused Code
                      </button>
                    )
                  )}

                  {!confirmReplace && fulfillment.can_claim && remainingClaims > 0 && (
                    <div className="portal-extra">
                      <h3>Need a code for another device?</h3>
                      <p className="portal-small">
                        Your plan allows {maxKeys} codes in total and you have used{' '}
                        {keys.length}. Each extra code works on one other device, redeems once, and
                        is tied to this account.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary portal-btn"
                        onClick={() => void handleClaim()}
                        disabled={busy !== null}
                      >
                        {busy === 'claim'
                          ? 'Creating your code…'
                          : `Claim code for another device (${remainingClaims} left)`}
                      </button>
                    </div>
                  )}
                </section>
              )}

              {!claimed && displayState === 'redeemed' && (
                <section className="portal-card portal-card-highlight" aria-labelledby="active-title">
                  <h2 id="active-title">Your membership is active</h2>
                  <p className="portal-muted">
                    This Patreon membership was already redeemed, so no new code is needed. Your
                    paid plan is active in Listenify.
                  </p>
                  <dl className="portal-facts">
                    {membershipPlan && (
                      <>
                        <dt>Plan</dt>
                        <dd>
                          {membershipPlan.name}
                          {formatPrice(membershipPlan) ? ` · ${formatPrice(membershipPlan)}` : ''}
                        </dd>
                      </>
                    )}
                    {fulfillment.redeemed_at && (
                      <>
                        <dt>Activated</dt>
                        <dd>{formatDate(fulfillment.redeemed_at)}</dd>
                      </>
                    )}
                  </dl>
                  {keys.length > 0 && (
                    <KeysList keys={keys} maxKeys={maxKeys} busy={busy !== null} onReplace={null} />
                  )}
                  {fulfillment.can_claim && remainingClaims > 0 && (
                    <div className="portal-extra">
                      <h3>Activate another device</h3>
                      <p className="portal-small">
                        Your plan allows {maxKeys} codes in total and you have used {keys.length}.
                        Claim one more code for another device. It redeems once and is tied to this
                        account.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary portal-btn"
                        onClick={() => void handleClaim()}
                        disabled={busy !== null}
                      >
                        {busy === 'claim'
                          ? 'Creating your code…'
                          : `Claim code for another device (${remainingClaims} left)`}
                      </button>
                    </div>
                  )}
                  <p className="portal-small">
                    Open Listenify on your device to use your plan. If a device is signed in to the
                    same account, refresh your membership in the app.
                  </p>
                </section>
              )}

              {!claimed && displayState === 'no_membership' && (
                <section className="portal-card" aria-labelledby="none-title">
                  <h2 id="none-title">No paid membership found</h2>
                  <p className="portal-muted">
                    Patreon is connected, but this Patreon account has no active paid membership for
                    Listenify right now. It may be pending, cancelled or expired.
                  </p>
                  <div className="portal-row">
                    <a
                      className="btn btn-primary"
                      href={status.patreon.creator_url || PLAN_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      View plans on Patreon
                    </a>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void handleRefresh()}
                      disabled={busy !== null}
                    >
                      Check again
                    </button>
                  </div>
                </section>
              )}

              {!claimed && displayState === 'declined' && (
                <section className="portal-card" aria-labelledby="declined-title">
                  <h2 id="declined-title">Patreon reported a payment problem</h2>
                  <p className="portal-muted">
                    Patreon shows a declined payment for this membership, so a code cannot be issued
                    yet. Check your payment method on Patreon. After it is fixed, verify again.
                  </p>
                  <div className="portal-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleRefresh()}
                      disabled={busy !== null}
                    >
                      Verify again
                    </button>
                    <a
                      className="btn btn-ghost"
                      href="https://www.patreon.com/settings/billing"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Patreon billing
                    </a>
                  </div>
                </section>
              )}

              {!claimed && displayState === 'free_member' && (
                <section className="portal-card" aria-labelledby="free-title">
                  <h2 id="free-title">A free Patreon account is not a purchase</h2>
                  <p className="portal-muted">
                    You follow Listenify on Patreon, but this account has no paid membership. A paid
                    plan is needed before a purchase code can be claimed.
                  </p>
                  <a
                    className="btn btn-primary"
                    href={status.patreon.creator_url || PLAN_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View plans on Patreon
                  </a>
                </section>
              )}

              {!claimed && displayState === 'unknown_tier' && (
                <section className="portal-card" aria-labelledby="tier-title">
                  <h2 id="tier-title">This membership tier is not recognized</h2>
                  <p className="portal-muted">
                    Your Patreon membership does not match a Listenify plan we can issue a code for.
                    No code was issued. Verify again after any plan change, or get help on GitHub.
                  </p>
                  <div className="portal-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleRefresh()}
                      disabled={busy !== null}
                    >
                      Verify again
                    </button>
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
              )}

              {!claimed && displayState === 'ineligible' && (
                <section className="portal-card" aria-labelledby="ineligible-title">
                  <h2 id="ineligible-title">No code can be issued right now</h2>
                  <p className="portal-muted">
                    Your account is verified, but this membership is not eligible to claim a
                    purchase code. No code was issued.
                  </p>
                  <div className="portal-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleRefresh()}
                      disabled={busy !== null}
                    >
                      Verify again
                    </button>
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
              )}

              {status.patreon.connected && !claimed && displayState !== 'not_connected' && (
                <section className="portal-secondary" aria-label="Patreon link">
                  <div>
                    <span className="portal-label">Patreon</span>
                    <p className="portal-small">
                      {status.patreon.last_verified_at
                        ? `Last verified ${formatDate(status.patreon.last_verified_at)}`
                        : 'Not verified yet'}
                    </p>
                  </div>
                  {displayState !== 'reauth' && (
                    <div className="portal-row">
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        onClick={() => void handleRefresh()}
                        disabled={busy !== null}
                      >
                        Verify membership
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        onClick={() => setConfirmDisconnect(true)}
                        disabled={busy !== null}
                      >
                        Disconnect Patreon
                      </button>
                    </div>
                  )}
                </section>
              )}

              {confirmDisconnect && (
                <div className="portal-confirm portal-card" role="group" aria-label="Confirm disconnect">
                  <p>
                    <strong>Disconnect Patreon?</strong> Listenify stops checking this Patreon
                    membership. Access that already came from Patreon ends. A redeemed activation
                    stays in your history, and independent grants are not changed.
                  </p>
                  <div className="portal-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleDisconnect()}
                      disabled={busy !== null}
                    >
                      Disconnect Patreon
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setConfirmDisconnect(false)}
                      disabled={busy !== null}
                    >
                      Keep connected
                    </button>
                  </div>
                </div>
              )}

              {independentGrants.length > 0 && (
                <section className="portal-card" aria-labelledby="independent-title">
                  <h2 id="independent-title">Other active access</h2>
                  <p className="portal-muted">
                    These memberships do not come from Patreon. Patreon changes do not remove them.
                  </p>
                  <ul className="portal-grants">
                    {independentGrants.map((grant, index) => (
                      <li key={`${grant.plan_id}-${grant.source}-${index}`}>
                        <strong>{grant.plan_name}</strong>
                        <span>{sourceLabel(grant.source)}</span>
                        <span className="portal-small">
                          {grant.is_lifetime
                            ? 'Lifetime access'
                            : grant.expires_at
                              ? `Active until ${formatDate(grant.expires_at)}`
                              : 'Active'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <p className="portal-small portal-footnote">
                Before buying a plan, check that the purchase path fits how you use Listenify. All
                payments, renewals and cancellations happen on Patreon. Questions?{' '}
                <a href={`${GITHUB_URL}/issues`} target="_blank" rel="noopener noreferrer">
                  Get help on GitHub
                </a>
                .
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

interface KeysListProps {
  keys: FulfillmentKeyInfo[]
  maxKeys: number
  busy: boolean
  onReplace: ((key: FulfillmentKeyInfo) => void) | null
}

function KeysList({ keys, maxKeys, busy, onReplace }: KeysListProps) {
  return (
    <div className="portal-keys-wrap">
      <p className="portal-keys-summary">
        {keys.length} of {maxKeys} {maxKeys === 1 ? 'code' : 'codes'} used
      </p>
      <ul className="portal-keys" aria-label="Issued activation codes">
        {keys.map((key) => (
          <li key={key.id} className={`portal-key portal-key-${key.state}`}>
            <div className="portal-key-info">
              <span className="portal-key-slot">Device {key.slot}</span>
              <code>{key.masked_key}</code>
              <span className="portal-small">
                {key.state === 'unused'
                  ? `Unused · issued ${formatDate(key.issued_at)}`
                  : key.state === 'redeemed'
                    ? `Active${key.redeemed_at ? ` since ${formatDate(key.redeemed_at)}` : ''}`
                    : 'Replaced · no longer valid'}
              </span>
            </div>
            {onReplace && key.state === 'unused' && (
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => onReplace(key)}
                disabled={busy}
                aria-label={`Replace unused code for device ${key.slot}`}
              >
                Replace
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function MembershipSummary({ plan, status }: { plan: PlanInfo | null; status: FulfillmentStatus }) {
  const verified = status.membership?.verified_at ?? status.patreon.last_verified_at
  return (
    <dl className="portal-facts">
      {plan && (
        <>
          <dt>Plan</dt>
          <dd>
            {plan.name}
            {formatPrice(plan) ? ` · ${formatPrice(plan)}` : ''}
          </dd>
        </>
      )}
      {status.membership?.patron_status && (
        <>
          <dt>Status</dt>
          <dd>{status.membership.patron_status.replace(/_/g, ' ')}</dd>
        </>
      )}
      {verified && (
        <>
          <dt>Verified</dt>
          <dd>{formatDate(verified)}</dd>
        </>
      )}
    </dl>
  )
}

interface CodeRevealProps {
  claimed: ClaimResult
  copied: boolean
  codeRef: React.RefObject<HTMLParagraphElement | null>
  onCopy: () => void
  onReplace: () => void
  canReplace: boolean
  mock: boolean
}

function CodeReveal({ claimed, copied, codeRef, onCopy, onReplace, canReplace, mock }: CodeRevealProps) {
  const multi = claimed.max_keys > 1
  return (
    <section className="portal-card portal-card-code" aria-labelledby="code-title">
      <h2 id="code-title">
        {multi ? `Activation code for device ${claimed.slot} of ${claimed.max_keys}` : 'Your activation code'}
      </h2>
      <p className="portal-muted">
        This code is tied to your account and your {claimed.plan.name} plan, and it redeems only
        once. It is shown only once and is not stored on this website. Save it now, then redeem it
        in the Listenify app while signed in as the same account.
        {multi && claimed.slot < claimed.max_keys
          ? ' You can claim more codes for other devices from this page later.'
          : ''}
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
      </p>
      {mock && <p className="portal-small portal-mock-note">Preview code. It is not valid in the app.</p>}
      <div className="portal-row">
        <button type="button" className="btn btn-primary" onClick={onCopy}>
          {copied ? 'Copied' : 'Copy code'}
        </button>
        {canReplace && (
          <button type="button" className="btn btn-ghost" onClick={onReplace}>
            Replace with a new code
          </button>
        )}
      </div>
      <div className="portal-guidance">
        <h3>Redeem in Listenify</h3>
        <ol>
          <li>Open Listenify and sign in with this same account.</li>
          <li>Open your plan or activation settings and paste the code.</li>
          <li>Confirm. Your plan turns on after the app verifies the code.</li>
        </ol>
        <p className="portal-small">
          Never share this code. Listenify staff will never ask for it. Do not paste it into chats,
          links or other websites.
        </p>
      </div>
    </section>
  )
}
