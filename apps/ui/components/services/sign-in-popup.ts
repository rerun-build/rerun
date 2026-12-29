import { desktopServiceSignInAvailable } from '@/lib/desktop-shell/service-sign-in'
import { rememberSignInService, signInWaitingPath, type SignInService } from '@/lib/oauth/sign-in-window'

const WIDTH = 500
const HEIGHT = 640
const WINDOW_NAME = 'rerun-sign-in'

function openWindow(url: string): Window | null {
    const left = window.screenX + (window.outerWidth - WIDTH) / 2
    const top = window.screenY + (window.outerHeight - HEIGHT) / 2
    return window.open(url, WINDOW_NAME, `width=${WIDTH},height=${HEIGHT},left=${left},top=${top},popup=yes`)
}

// A popup opened after the install and start round-trips is too far from the click and gets
// blocked. So the window opens inside the click handler, on the page that says what is being
// connected, and is pointed at the authorization URL once it is known.
export function openPendingSignInPopup(service: SignInService): Window | null {
    // The desktop app runs the sign-in in the system browser: no window to open here.
    if (desktopServiceSignInAvailable()) return null
    const popup = openWindow('about:blank')
    if (!popup) return null
    // A window of that name left on a provider's page by an abandoned sign-in is still
    // cross-origin here: reading it throws, redirecting it works, and its page remembers the app itself.
    try {
        popup.document.documentElement.style.background = getComputedStyle(document.body).backgroundColor
        rememberSignInService(popup.sessionStorage, service)
    } catch {}
    popup.location.replace(new URL(signInWaitingPath(service), window.location.origin).href)
    popup.focus()
    return popup
}

// `replace`: going back from the provider's page never lands on a wait that nothing ends.
export function redirectPendingSignInPopup(pending: Window | null | undefined, url: string): Window | null {
    if (!pending || pending.closed) return openWindow(url)
    pending.location.replace(url)
    return pending
}
