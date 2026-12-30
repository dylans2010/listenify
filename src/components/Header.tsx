import { useRef, useState } from 'react'
import { asset } from '../assets'
import { PORTAL_HREF } from '../lib/routes'

const links = [
  { href: '#features', label: 'Features' },
  { href: '#icons', label: 'Icons' },
  { href: '#plans', label: 'Plans' },
  { href: '#privacy', label: 'Privacy' },
]

export default function Header() {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)

  function followLink(href: string) {
    setOpen(false)
    document.getElementById(href.slice(1))?.focus({ preventScroll: true })
  }

  return (
    <header className="site-header" onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        setOpen(false)
        toggle.current?.focus()
      }
    }}>
      <div className="wrap header-inner">
        <a className="brand" href="#top" onClick={() => followLink('#top')}>
          <img src={asset('mark.webp')} alt="" width={32} height={32} />
          Listenify
        </a>
        <button
          className="menu-toggle"
          type="button"
          ref={toggle}
          aria-expanded={open}
          aria-controls="primary-nav"
          onClick={() => setOpen(!open)}
        >
          {open ? 'Close' : 'Menu'}
        </button>
        <nav id="primary-nav" className="primary-nav" aria-label="Primary" data-open={open}>
          {links.map(({ href, label }) => (
            <a key={href} href={href} onClick={() => followLink(href)}>{label}</a>
          ))}
          <a href={PORTAL_HREF} onClick={() => setOpen(false)}>Claim code</a>
          <a className="nav-install" href="#download" onClick={() => followLink('#download')}>Get Listenify</a>
        </nav>
      </div>
    </header>
  )
}
