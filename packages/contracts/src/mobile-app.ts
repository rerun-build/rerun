export type MobileOs = 'ios' | 'android'

export const MOBILE_APP_PACKAGE_ID = 'build.rerun.app'

// The pages of the mobile app on its stores, opened by the web app, the landing and the app itself.
export const MOBILE_STORE_URLS: Record<MobileOs, string> = {
    ios: 'https://apps.apple.com/app/id6825274993',
    android: `https://play.google.com/store/apps/details?id=${MOBILE_APP_PACKAGE_ID}`,
}

export function detectMobileOs(userAgent: string): MobileOs | null {
    if (/Android/i.test(userAgent)) return 'android'
    if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios'
    return null
}
