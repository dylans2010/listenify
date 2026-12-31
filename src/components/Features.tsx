import { useRef, useState } from 'react'
import { asset } from '../assets'
import Symbol from './Symbol'

const tracks = [
  { title: 'After the Ridge', artist: 'North Signal', duration: '4:28', cover: 'after-the-ridge.webp' },
  { title: 'Night Ferry', artist: 'Static Harbour', duration: '3:51', cover: 'night-ferry-small.webp' },
  { title: 'Low Current', artist: 'Glass Meridian', duration: '5:06' },
]

const moreFeatures = [
  { title: 'Library and playlists', icon: 'library', text: 'Import audio, video or ZIP files. Build playlists or transfer them by link and review tracks that need a match.' },
  { title: 'Timed lyrics', icon: 'lyrics', text: 'Follow along when lyrics are available. Tap a line to jump to it, or translate the words as you listen.' },
  { title: 'Sound controls', icon: 'mix', text: 'Explore equalization, stereo, dynamics and speed controls, plus Listenify DJ, Sing and radio.' },
  { title: 'Listening history', icon: 'previous', text: 'See your listening history in Rewind and explore library sharing with Listenify Connect.' },
] as const

function LibraryPreview() {
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const words = query.trim().toLowerCase().split(/\s+/)
  const results = tracks.filter(({ title, artist }) =>
    words.every((word) => `${title} ${artist}`.toLowerCase().includes(word)),
  )

  return (
    <div className="library-preview">
      <label htmlFor="sample-search">Search the sample library</label>
      <div className="library-field">
        <Symbol name="search" size={19} />
        <input id="sample-search" ref={search} name="sample-search" type="search" autoComplete="off"
          placeholder="Try Night Ferry…" value={query} onChange={(event) => setQuery(event.target.value)} />
        {query && <button type="button" className="library-clear" onClick={() => {
          setQuery('')
          search.current?.focus()
        }} aria-label="Clear search"><Symbol name="close" size={17} /></button>}
      </div>
      <p className="library-count" role="status">{results.length} {results.length === 1 ? 'track' : 'tracks'}</p>
      {results.length > 0 ? (
        <ul className="library-tracks" aria-label="Sample tracks">
          {results.map(({ title, artist, duration, cover }) => (
            <li key={title}>
              {cover ? <img src={asset(cover)} alt="" width={42} height={42} loading="lazy" />
                : <span className="track-placeholder" aria-hidden="true"><Symbol name="library" size={17} /></span>}
              <span><strong>{title}</strong><small>{artist}</small></span>
              <span className="track-duration">{duration}</span>
            </li>
          ))}
        </ul>
      ) : <p className="library-empty">No matches. Try a track title or artist.</p>}
    </div>
  )
}

export default function Features() {
  return (
    <section className="section feature-section" id="features" tabIndex={-1} aria-labelledby="features-title">
      <div className="wrap">
        <div className="feature-story">
          <header className="section-heading">
            <h2 id="features-title">Find your next track.</h2>
            <p>Search your local library on-device by song, artist, or lyrics you already have. Narrow the results by artist, year, or downloaded tracks.</p>
          </header>
          <LibraryPreview />
        </div>

        <div className="mix-story">
          <div className="mix-copy">
            <h3>Let one track flow into the next.</h3>
            <p>AutoMix can use beat and loudness information to blend downloaded tracks.</p>
          </div>
          <figure className="mix-preview">
            <div className="mix-tracks" aria-hidden="true">
              <div><img src={asset('after-the-ridge.webp')} alt="" width={52} height={52} loading="lazy" /><span>After the Ridge</span></div>
              <Symbol name="mix" size={23} />
              <div><img src={asset('night-ferry-small.webp')} alt="" width={52} height={52} loading="lazy" /><span>Night Ferry</span></div>
            </div>
            <div className="waveform" aria-hidden="true">
              {Array.from({ length: 42 }, (_, i) => <i key={i} style={{ height: `${20 + (i * 43 % 29) * 2.4}%` }} />)}
            </div>
            <figcaption>Illustrated AutoMix transition</figcaption>
          </figure>
        </div>

        <div className="feature-index">
          {moreFeatures.map(({ title, icon, text }) => (
            <article key={title}>
              <Symbol name={icon} />
              <div><h3>{title}</h3><p>{text}</p></div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
