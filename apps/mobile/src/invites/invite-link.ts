import { heldLinks } from '@/lib/held-link'

// An invitation's link, `rerun://invite/<token>?server=<origin>`, as the invitation's page opens it on a
// phone. It waits here for the person to be signed in, then is accepted once. `server`: the address the
// invitation was opened at, null for a link that does not say.
const INVITE_LINK = /^(?:rerun:\/)?\/invite\/([0-9a-f-]{36})\/?(?:\?([^#]*))?(?:#.*)?$/i

const invites = heldLinks<{ token: string; server: string | null }>('invite')

function originOf(raw: string | null): string | null {
    if (!raw) return null
    try {
        const { protocol, origin } = new URL(raw)
        return protocol === 'https:' || protocol === 'http:' ? origin : null
    } catch {
        return null
    }
}

export function holdInvite(path: string): boolean {
    const [, token, query] = INVITE_LINK.exec(path) ?? []
    if (!token) return false
    invites.hold({ token: token.toLowerCase(), server: originOf(new URLSearchParams(query ?? '').get('server')) })
    return true
}

// The hub the app is signed in to answers for its own invitations only.
export function isSameServer(server: string, apiUrl: string): boolean {
    return server === originOf(apiUrl)
}

export const forgetInvite = invites.forget
export const usePendingInvite = invites.usePending
