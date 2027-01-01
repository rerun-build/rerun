import { TRIAL_DAYS } from '@rerun/contracts'

export const site = {
    // The web app manifest's, which no request locale reaches. Every page reads the `layout.site` messages.
    description:
        `Pick a ready-to-run AI agent from the library or build your own, connect your tools, and it runs 24/7 on your own private machine in the cloud. Free ${TRIAL_DAYS}-day trial.`,
    url: 'https://app.rerun.build',
    // Captured from `/render/brand/default`, so the card always matches the React stage. Relative on
    // purpose: `metadataBase` resolves it onto this host, which is the one that serves it.
    ogImage: '/og/brand/default',
    ogImageSize: { width: 2400, height: 1260 },
} as const

export const HELP_EMAIL = 'help@rerun.build'

export function landingUrl(path: string): string {
    const base = (process.env.NEXT_PUBLIC_LANDING_URL ?? 'https://rerun.build').replace(/\/$/, '')
    return `${base}${path}`
}

export const LANDING_ORIGIN = new URL(landingUrl('/')).origin
const LOCAL_ORIGIN = /^http:\/\/localhost:\d+$/

// The landing, and outside production any local port, where the site runs while it is developed.
export function isLandingOrigin(origin: string): boolean {
    return origin === LANDING_ORIGIN || (process.env.NODE_ENV !== 'production' && LOCAL_ORIGIN.test(origin))
}

// A path of the landing, never a URL: an open redirect would let anyone send a buyer elsewhere.
const LANDING_PATH = /^\/[\w-]+(\/[\w-]+)*$/

// Where a buyer who leaves Checkout goes back to: the landing page that sent them, passed as `from`.
export function landingReturnUrl(from: string | null, fallback = '/'): string {
    return landingUrl(from && LANDING_PATH.test(from) ? from : fallback)
}

export function docsUrl(path = ''): string {
    return `https://docs.rerun.build${path}`
}
