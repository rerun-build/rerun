import { internalPath } from '@/lib/auth/internal-path'
import { PUBLISHED_AUTH_ROUTE } from '@/lib/published/links'
import { isDesktopOpenPath } from '@rerun/contracts'

// Pages that only make sense in this browser: the other `/auth` pages (the desktop hand-off, a
// callback, the second step) and the round trip that hands a published page's host its ticket.
function staysInBrowser(path: string): boolean {
    return path.startsWith('/auth') || path.startsWith(PUBLISHED_AUTH_ROUTE)
}

// The page a browser offers to open in the desktop app. Signed out, a link lands on the sign-in page:
// the page it was going to is offered, since the app is signed in.
export function desktopOpenTargetOf(pathname: string, search: string): string | null {
    if (pathname === '/auth') {
        const next = internalPath(new URLSearchParams(search).get('next'), '')
        return next && !staysInBrowser(next) && isDesktopOpenPath(next) ? next : null
    }
    if (staysInBrowser(pathname)) return null
    const path = `${pathname}${search}`
    return isDesktopOpenPath(path) ? path : null
}
