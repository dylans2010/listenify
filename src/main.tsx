import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { isPortalPath, takeTempKeyFromUrl } from './lib/routes'
import './styles.css'

const root = createRoot(document.getElementById('root')!)

if (isPortalPath()) {
  const tempKey = takeTempKeyFromUrl()
  let active = true
  window.addEventListener('pagehide', () => {
    active = false
    root.unmount()
  }, { once: true })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload()
  })
  void import('./components/PurchaseCode').then(({ default: PurchaseCode }) => {
    if (active) root.render(<StrictMode><PurchaseCode initialTempKey={tempKey} /></StrictMode>)
  })
} else {
  root.render(<StrictMode><App /></StrictMode>)
}
