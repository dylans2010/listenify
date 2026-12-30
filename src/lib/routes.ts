/** Route helpers for the static site. The claim portal lives at /purchase-code/. */

export const PORTAL_ROUTE = 'purchase-code'

export function isPortalPath(pathname: string = window.location.pathname): boolean {
  return new RegExp(`/${PORTAL_ROUTE}/?$`).test(pathname)
}

/** Relative link to the portal from the public site root. */
export const PORTAL_HREF = './purchase-code/'

/** Relative link back to the public site from the portal route. */
export const HOME_HREF = '../'
