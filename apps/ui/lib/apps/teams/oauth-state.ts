import { DAY_MS } from '@rerun/contracts'
import { openSecret, sealSecret } from '@/lib/auth/two-step/seal'

// The workspace a Microsoft sign-in is for, and the member who asked. Sealed, so it can neither be read nor
// forged. The link sent to the Teams admin carries it for a week: it opens a page that names the workspace.
export type TeamsInvite = { workspaceId: number; userId: string }

// What goes to Microsoft and back. The nonce is also in a cookie of the browser that left: a Microsoft page
// opened from a forwarded link, without the page that names the workspace, comes back to nothing.
export type TeamsSignInState = TeamsInvite & { nonce: string }

export const SIGN_IN_NONCE_COOKIE = 'rerun-teams-sign-in'
export const SIGN_IN_TTL_MS = 60 * 60_000
const INVITE_TTL_MS = 7 * DAY_MS

type Purpose = 'invite' | 'signIn'
type Sealed = { purpose?: unknown; workspaceId?: unknown; userId?: unknown; nonce?: unknown; expiresAt?: unknown }

function open(purpose: Purpose, sealed: string | null, now: number): (TeamsInvite & { nonce: unknown }) | null {
    if (!sealed) return null
    try {
        const { workspaceId, userId, nonce, ...rest } = JSON.parse(openSecret(sealed)) as Sealed
        if (rest.purpose !== purpose || typeof workspaceId !== 'number' || typeof userId !== 'string') return null
        return typeof rest.expiresAt === 'number' && rest.expiresAt > now ? { workspaceId, userId, nonce } : null
    } catch {
        return null
    }
}

export function sealAdminInvite({ workspaceId, userId }: TeamsInvite, now = Date.now()): string {
    return sealSecret(JSON.stringify({ purpose: 'invite', workspaceId, userId, expiresAt: now + INVITE_TTL_MS }))
}

export function openAdminInvite(sealed: string | null, now = Date.now()): TeamsInvite | null {
    const invite = open('invite', sealed, now)
    return invite && { workspaceId: invite.workspaceId, userId: invite.userId }
}

export function sealSignInState({ workspaceId, userId, nonce }: TeamsSignInState, now = Date.now()): string {
    return sealSecret(JSON.stringify({ purpose: 'signIn', workspaceId, userId, nonce, expiresAt: now + SIGN_IN_TTL_MS }))
}

export function openSignInState(sealed: string | null, now = Date.now()): TeamsSignInState | null {
    const state = open('signIn', sealed, now)
    return state && typeof state.nonce === 'string' && state.nonce ? { workspaceId: state.workspaceId, userId: state.userId, nonce: state.nonce } : null
}
