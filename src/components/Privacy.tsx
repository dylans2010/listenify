import { GITHUB_URL } from '../assets'
import Symbol from './Symbol'

export default function Privacy() {
  return (
    <section className="section privacy-section" id="privacy" tabIndex={-1} aria-labelledby="privacy-title">
      <div className="wrap privacy-layout">
        <div>
          <h2 id="privacy-title">Your library lives on your device.</h2>
          <p>Play your local library without creating an account. Listenify indexes local tracks on your device so you can search them offline.</p>
          <a className="text-link" href={GITHUB_URL}>Browse the app source <Symbol name="external" size={16} /></a>
        </div>
        <div className="privacy-note">
          <Symbol name="shield" size={32} />
          <div>
            <h3>Connected features</h3>
            <p>Connected features, such as library sharing and paid-plan activation, can have separate sign-in requirements.</p>
          </div>
        </div>
      </div>
    </section>
  )
}
