// The call on screen, reachable from outside it: the End button of its Live Activity and of its
// Android notification open this link, which hangs up whatever the app shows.
export const CALL_END_LINK = 'rerun://call-end'

let hangUp: (() => void) | null = null

export function onHangUpRequest(handler: () => void): () => void {
    hangUp = handler
    return () => {
        if (hangUp === handler) hangUp = null
    }
}

// True for the link of an End button: it is answered here and opens no screen.
export function hangUpFromLink(path: string): boolean {
    if (!/(^|[/:])call-end(?:[/?#]|$)/.test(path)) return false
    hangUp?.()
    return true
}
