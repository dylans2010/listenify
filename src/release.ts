export const APP_REPOSITORY = 'https://github.com/dylans2010/Opentune'
export const SITE_REPOSITORY = 'https://github.com/dylans2010/listenify'
export const SITE_URL = 'https://dylans2010.github.io/listenify/'
export const RELEASES_URL = `${APP_REPOSITORY}/releases`
export const LATEST_RELEASE_URL = `${APP_REPOSITORY}/releases/latest`
export const PLAN_URL = 'https://www.patreon.com/c/buy_listenify/membership'
export const CERTIFICATE_URL = 'https://dxsign.cc/purchase?register=1'

function packageFor(version: string, fileName: string, sizeMb: number) {
  return {
    version,
    fileName,
    sizeMb,
    url: `${RELEASES_URL}/download/v${version}/${fileName}`,
  }
}

const iosVersion = '2.0.3'
const macVersion = '2.0.2'

export const release = {
  version: iosVersion,
  notes: `${APP_REPOSITORY}/releases/tag/v${iosVersion}`,
  ios: {
    ...packageFor(iosVersion, `Listenify-${iosVersion}.ipa`, 81),
    minimum: 'iOS or iPadOS 18+',
    anchor: 'install-ios',
  },
  mac: {
    ...packageFor(macVersion, `Listenify-${macVersion}-macOS.zip`, 27),
    minimum: 'macOS 26+',
    anchor: 'install-mac',
  },
}
