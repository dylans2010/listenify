/** Route helpers for the static site. The claim portal lives at /purchase-code/. */

export const PORTAL_ROUTE = 'purchase-code'

export function isPortalPath(pathname: string = window.location.pathname): boolean {
  return new RegExp(`/${PORTAL_ROUTE}(?:/index\\.html|/)?$`).test(pathname)
}

/** Relative link to the portal from the public site root. */
export const PORTAL_HREF = './purchase-code/'

/** Relative link back to the public site from the portal route. */
export const HOME_HREF = '../'

/**
 * Read the temporary key from the purchase return link. The fragment is
 * preferred so the key never reaches server logs. The key is removed from the
 * address bar right away.
 */
export function takeTempKeyFromUrl(): string {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const queryParams = new URLSearchParams(window.location.search)
  if (!hashParams.has('temp_key') && !queryParams.has('temp_key')) return ''
  const key = (hashParams.get('temp_key') ?? queryParams.get('temp_key') ?? '').trim()

  hashParams.delete('temp_key')
  queryParams.delete('temp_key')
  const hash = hashParams.toString()
  const query = queryParams.toString()
  const clean = `${window.location.pathname}${query ? `?${query}` : ''}${hash ? `#${hash}` : ''}`
  window.history.replaceState({}, document.title, clean)
  return key
}
