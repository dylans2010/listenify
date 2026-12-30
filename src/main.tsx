import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import PurchaseCode from './components/PurchaseCode'
import { isPortalPath } from './lib/routes'
import './styles.css'

const portal = isPortalPath()

createRoot(document.getElementById('root')!).render(
  <StrictMode>{portal ? <PurchaseCode /> : <App />}</StrictMode>,
)
