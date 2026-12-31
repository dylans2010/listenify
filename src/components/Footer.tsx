import { GITHUB_URL, WEBSITE_REPO_URL } from '../assets'
import { PORTAL_HREF } from '../lib/routes'
import Brand from './Brand'

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="wrap footer-layout">
        <div><Brand href="#top" /><p>A local music player by Dylan.</p></div>
        <nav aria-label="Footer">
          <a href="#install-ios">iPhone &amp; iPad</a>
          <a href="#install-mac">Mac</a>
          <a href={PORTAL_HREF}>Purchase code</a>
          <a href="#privacy">Privacy</a>
          <a href={`${GITHUB_URL}/issues`}>Support</a>
          <a href={GITHUB_URL}>App source</a>
          <a href={WEBSITE_REPO_URL}>Website source</a>
          <a href="https://www.patreon.com/policy/legal">Patreon terms</a>
          <a href="https://www.patreon.com/policy/privacy">Patreon privacy</a>
        </nav>
      </div>
    </footer>
  )
}
