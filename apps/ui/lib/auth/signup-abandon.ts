import type { SignupLeaveEvent } from '@rerun/analytics'

// A page going away fires `beforeunload`, then `visibilitychange` to hidden, then `pagehide`. The
// hidden step alone cannot tell that departure from a tab switch, and is the one that must send at
// once (a backgrounded tab may be killed before `pagehide` ever fires), so `beforeunload` is kept
// as the flag that turns it into a page leave. The flag is spent on the first hidden and dropped
// when the page shows again, in case another handler cancelled the unload.
export function createLeaveWatcher(leave: (event: SignupLeaveEvent) => void) {
    let unloading = false
    return {
        beforeUnload: () => {
            unloading = true
        },
        hidden: () => {
            const event: SignupLeaveEvent = unloading ? 'pagehide' : 'hidden'
            unloading = false
            leave(event)
        },
        visible: () => {
            unloading = false
        },
        pageHide: () => leave('pagehide'),
    }
}
