import { CERTIFICATE_URL, IOS_DOWNLOAD_URL, MAC_DOWNLOAD_URL, MAC_VERSION, RELEASES_URL, VERSION } from '../assets'
import Symbol from './Symbol'

export default function Download() {
  return (
    <section className="section download-section" id="download" tabIndex={-1} aria-labelledby="download-title">
      <div className="wrap">
        <header className="section-heading">
          <h2 id="download-title">Get Listenify.</h2>
          <p>Choose your device for installation instructions and the GitHub download.</p>
          <a className="text-link" href={RELEASES_URL}>All releases <Symbol name="external" size={16} /></a>
        </header>
        <div className="download-grid">
          <article id="install-ios" tabIndex={-1} aria-labelledby="ios-title">
            <Symbol name="phone" size={29} />
            <h3 id="ios-title">iPhone &amp; iPad</h3>
            <p className="platform-meta">v{VERSION} · iOS or iPadOS 18+ · 81 MB</p>
            <p>Includes the Apple Watch app for watchOS 9 or later.</p>
            <details id="install">
              <summary>Installation requirements</summary>
              <p>Use a compatible signing certificate and provisioning profile. Download the IPA, then sign and install it using your signing tool’s instructions. <a href={CERTIFICATE_URL}>DxSign</a> is a third-party certificate provider.</p>
            </details>
            <p className="platform-note">The IPA requires signing before installation.</p>
            <a className="btn btn-primary" href={IOS_DOWNLOAD_URL}><Symbol name="down" size={18} /> Download iPhone &amp; iPad IPA</a>
          </article>
          <article id="install-mac" tabIndex={-1} aria-labelledby="mac-title">
            <Symbol name="laptop" size={29} />
            <h3 id="mac-title">Mac</h3>
            <p className="platform-meta">v{MAC_VERSION} · macOS 26+ · 27 MB</p>
            <p>Download and unzip the archive, then move Listenify to Applications.</p>
            <details>
              <summary>Installation help</summary>
              <p>If macOS reports a problem opening it, check the <a href={`${RELEASES_URL}/tag/v${MAC_VERSION}`}>release notes</a> or contact the maintainer.</p>
            </details>
            <a className="btn btn-primary" href={MAC_DOWNLOAD_URL}><Symbol name="down" size={18} /> Download Mac ZIP</a>
          </article>
        </div>
      </div>
    </section>
  )
}
