import { useState } from 'react'
import { asset } from '../assets'

const icons = [
  { file: 'icon', label: 'Original' },
  { file: 'icon-aurora', label: 'Aurora' },
  { file: 'icon-crimson', label: 'Crimson' },
  { file: 'icon-midnight', label: 'Midnight' },
  { file: 'icon-mono', label: 'Mono' },
  { file: 'icon-dark', label: 'Dark' },
]

export default function IconGallery() {
  const [selected, setSelected] = useState(icons[0])
  return (
    <section className="section" id="icons" tabIndex={-1} aria-labelledby="icons-title">
      <div className="wrap icons-layout">
        <header className="section-heading">
          <h2 id="icons-title">Make it yours.</h2>
          <p>Preview a few of the app icons you can choose for your Home Screen.</p>
        </header>
        <div className="icon-showcase">
          <div className="icon-display">
            <img key={selected.file} src={asset(`${selected.file}.webp`)} alt="" width={116} height={116} loading="lazy" />
            <p aria-live="polite">Previewing {selected.label}</p>
          </div>
          <ul className="icon-gallery" aria-label="Listenify app icon previews">
            {icons.map((icon) => (
              <li key={icon.file}>
                <button type="button" aria-pressed={selected === icon} onClick={() => setSelected(icon)}>
                  <img src={asset(`${icon.file}.webp`)} alt="" width={48} height={48} loading="lazy" />
                  <span>{icon.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
