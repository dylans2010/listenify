import { useRef, useState } from 'react'
import { PORTAL_HREF } from '../lib/routes'
import Brand from './Brand'
import Symbol from './Symbol'

const links = [
  ['features', 'Features'],
  ['icons', 'App icons'],
  ['privacy', 'Privacy'],
  ['plans', 'Plans'],
]

export default function Header() {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)

  function follow(id: string) {
    setOpen(false)
    document.getElementById(id)?.focus({ preventScroll: true })
  }

  return (
    <header className="site-header" onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        setOpen(false)
        toggle.current?.focus()
      }
    }}>
      <div className="wrap header-inner">
        <Brand href="#top" onClick={() => follow('top')} />
        <button ref={toggle} type="button" className="menu-toggle btn btn-ghost"
          aria-expanded={open} aria-controls="primary-nav" onClick={() => setOpen(!open)}>
          <Symbol name={open ? 'close' : 'menu'} size={18} />
          {open ? 'Close' : 'Menu'}
        </button>
        <nav id="primary-nav" className="primary-nav" data-open={open} aria-label="Primary">
          {links.map(([id, label]) => <a key={id} href={`#${id}`} onClick={() => follow(id)}>{label}</a>)}
          <a className="mobile-claim" href={PORTAL_HREF}>Purchase code</a>
          <a className="mobile-download btn btn-primary" href="#download" onClick={() => follow('download')}>Download</a>
        </nav>
        <div className="header-actions">
          <a href={PORTAL_HREF}>Purchase code</a>
          <a className="btn btn-ghost" href="#download" onClick={() => follow('download')}>Download <Symbol name="down" size={16} /></a>
        </div>
      </div>
    </header>
  )
}
