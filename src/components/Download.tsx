import { PORTAL_HREF } from '../lib/routes'
import { CERTIFICATE_URL, RELEASES_URL, release } from '../release'

export default function Download() {
  const { ios, mac } = release

  return (
    <section className="download-section" id="download" tabIndex={-1} aria-labelledby="download-title">
      <div className="wrap">
        <div className="section-intro download-intro">
          <div>
            <h2 id="download-title">Get Listenify.</h2>
            <p>Choose your device for installation instructions and the GitHub download.</p>
          </div>
          <a className="text-link" href={release.notes}>Release notes for {release.version} <span aria-hidden="true">↗</span></a>
        </div>
        <nav className="platform-nav" aria-label="Installation by device">
          <a className="text-link" href={`#${ios.anchor}`}>iPhone &amp; iPad</a>
          <a className="text-link" href={`#${mac.anchor}`}>Mac</a>
        </nav>
        <div className="platforms">
          <article id={ios.anchor} tabIndex={-1} aria-labelledby="ios-title">
            <h3 id="ios-title">iPhone &amp; iPad</h3>
            <p className="platform-meta">{ios.minimum} · v{ios.version} · IPA · {ios.sizeMb} MB</p>
            <h4>Before you download</h4>
            <p>Includes the Apple Watch app. This GitHub package requires signing before you can install it.</p>
            <ol>
              <li>Have a compatible signing certificate and provisioning profile ready.</li>
              <li>Download the IPA, then sign and install it using your signing tool’s instructions.</li>
            </ol>
            <p className="provider-link"><a href={CERTIFICATE_URL}>DxSign</a> is a third-party signing certificate provider.</p>
            <a className="button button-download" href={ios.url}>Download iPhone &amp; iPad IPA <span aria-hidden="true">↓</span></a>
            <p className="filename">{ios.fileName}</p>
          </article>
          <article id={mac.anchor} tabIndex={-1} aria-labelledby="mac-title">
            <h3 id="mac-title">Mac</h3>
            <p className="platform-meta">{mac.minimum} · v{mac.version} · ZIP · {mac.sizeMb} MB</p>
            <h4>Install on your Mac</h4>
            <p>Download and unzip the archive, then move Listenify to Applications.</p>
            <p>If macOS reports a problem opening it, check the release notes or contact the maintainer before proceeding.</p>
            <a className="button button-download" href={mac.url}>Download Mac ZIP <span aria-hidden="true">↓</span></a>
            <p className="filename">{mac.fileName}</p>
          </article>
        </div>
        <div className="download-post">
          <p>
            Bought a paid plan on Patreon?{' '}
            <a className="text-link" href={PORTAL_HREF}>Claim your purchase code</a> with your
            Listenify account, then redeem it in the app.
          </p>
          <a className="text-link" href={RELEASES_URL}>All releases on GitHub <span aria-hidden="true">↗</span></a>
        </div>
      </div>
    </section>
  )
}
