import { asset } from '../assets'
import Symbol from './Symbol'

export default function Hero() {
  return (
    <section className="hero" id="top" tabIndex={-1} aria-labelledby="hero-title">
      <picture className="hero-image">
        <source media="(max-width: 700px)" srcSet={asset('night-ferry-small.webp')} />
        <img src={asset('night-ferry.webp')} alt="" width={1440} height={960} fetchPriority="high" />
      </picture>
      <div className="wrap hero-layout">
        <div className="hero-copy">
          <h1 id="hero-title">Your music.<br /> In your hands.</h1>
          <p className="hero-lede">A local music player for iPhone, iPad and Mac. Bring your library, search on-device, and let AutoMix keep the music moving.</p>
          <div className="hero-actions">
            <a className="btn btn-primary" href="#download"><Symbol name="down" /> Download Listenify</a>
            <a className="text-link" href="#features">Explore features <Symbol name="arrow" size={17} /></a>
          </div>
        </div>
        <figure className="hero-preview">
          <div className="player" aria-hidden="true">
            <div className="player-header">
              <img src={asset('mark.webp')} alt="" width={19} height={19} />
              <span>Now Playing</span>
              <Symbol name="lyrics" size={16} />
            </div>
            <img className="player-cover" src={asset('night-ferry-small.webp')} alt="" width={720} height={480} />
            <div className="player-track">
              <div><strong>Night Ferry</strong><small>Static Harbour</small></div>
              <span className="player-play"><Symbol name="play" size={22} /></span>
            </div>
            <div className="player-progress"><span>1:42</span><i /><span>3:51</span></div>
          </div>
          <figcaption>Now Playing concept</figcaption>
        </figure>
      </div>
      <nav className="hero-devices" aria-label="Platform installation">
        <div className="wrap hero-device-links">
          <a href="#install-ios"><Symbol name="phone" size={19} /> <span>iPhone &amp; iPad</span></a>
          <a href="#install-mac"><Symbol name="laptop" size={20} /> <span>Mac</span></a>
        </div>
      </nav>
    </section>
  )
}
