import { asset } from '../assets'
import { PORTAL_HREF } from '../lib/routes'
import { APP_REPOSITORY, PLAN_URL, RELEASES_URL, SITE_REPOSITORY, release } from '../release'

export default function Footer() {
  return (
    <footer className="wrap site-footer">
      <a className="brand" href="#top">
        <img src={asset('mark.webp')} alt="" width={28} height={28} />
        Listenify
      </a>
      <nav aria-label="Footer">
        <a href={`#${release.ios.anchor}`}>iPhone &amp; iPad installation</a>
        <a href={`#${release.mac.anchor}`}>Mac installation</a>
        <a href={PLAN_URL} target="_blank" rel="noopener noreferrer">Purchase Paid Plans</a>
        <a href={PORTAL_HREF}>Claim Purchase Code</a>
        <a href={RELEASES_URL}>Releases</a>
        <a href={APP_REPOSITORY}>App source</a>
        <a href={SITE_REPOSITORY}>Website source</a>
      </nav>
    </footer>
  )
}
