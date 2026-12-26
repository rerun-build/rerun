export const DEMO_ROOT = '/demo'

// On the pages of a public demo: what the app runs around every page (cookie banner, analytics, the service
// worker) stays off, as on a published page.
export const PUBLIC_DEMO_MARKER = 'data-public-demo'

export const isDemoPath = (pathname: string): boolean => pathname === DEMO_ROOT || pathname.startsWith(`${DEMO_ROOT}/`)

export const onDemoPage = (): boolean => typeof window !== 'undefined' && isDemoPath(window.location.pathname)
