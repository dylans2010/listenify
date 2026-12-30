import { HOME_HREF, isPortalPath } from './lib/routes'
import {
  APP_REPOSITORY,
  CERTIFICATE_URL,
  LATEST_RELEASE_URL,
  PLAN_URL,
  RELEASES_URL,
  SITE_REPOSITORY,
  SITE_URL,
  release,
} from './release'

export const asset = (name: string) =>
  `${isPortalPath() ? HOME_HREF : import.meta.env.BASE_URL}assets/${name}`

export const GITHUB_URL = APP_REPOSITORY
export const WEBSITE_REPO_URL = SITE_REPOSITORY
export const VERSION = release.ios.version
export const MAC_VERSION = release.mac.version
export const IOS_DOWNLOAD_URL = release.ios.url
export const MAC_DOWNLOAD_URL = release.mac.url

export { CERTIFICATE_URL, LATEST_RELEASE_URL, PLAN_URL, RELEASES_URL, SITE_URL }
