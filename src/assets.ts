import { isPortalPath } from './lib/routes'

export function asset(name: string) {
  const base = import.meta.env.PROD && isPortalPath() ? '../' : import.meta.env.BASE_URL
  return `${base}assets/${name}`
}

export const GITHUB_URL = 'https://github.com/dylans2010/Opentune'
export const RELEASES_URL = `${GITHUB_URL}/releases`
export const WEBSITE_REPO_URL = 'https://github.com/dylans2010/listenify'
export const PLAN_URL = 'https://www.patreon.com/c/buy_listenify/membership'
export const CERTIFICATE_URL = 'https://dxsign.cc/purchase?register=1'

export const VERSION = '2.0.3'
export const MAC_VERSION = '2.0.2'
export const IOS_DOWNLOAD_URL = `${RELEASES_URL}/download/v${VERSION}/Listenify-${VERSION}.ipa`
export const MAC_DOWNLOAD_URL = `${RELEASES_URL}/download/v${MAC_VERSION}/Listenify-${MAC_VERSION}-macOS.zip`
