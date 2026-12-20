import 'server-only'
import type { NextResponse } from 'next/server'
import { AppError } from '@/lib/i18n/action-error'
import { openContext, sealContext, setContextCookie } from '@/lib/oauth/context-cookie'
import { openPrivate, sealPrivate } from '@/lib/oauth/mobile-ticket'
import { requestOrigin } from '@/lib/request-host'

// Rerun's own Microsoft Entra app (multi-tenant, `RERUN_AZURE_CLIENT_ID` / `_SECRET`): the person signs in
// with their work account and Rerun gets an Azure Resource Manager token on their behalf, which only
// serves while the resource is set up. Without the app, only the endpoint and key form is offered.

const ARM_SCOPE = 'https://management.azure.com/user_impersonation'

export const AZURE_COOKIE_PATH = '/api/oauth/azure'
const STATE_COOKIE_PREFIX = 'azure_oauth_'
const TOKEN_COOKIE = 'azure_arm'
// Entra's tokens last about an hour; a set-up left longer starts over with a new sign-in.
const TOKEN_TTL_MS = 50 * 60_000

function azureAuthority(): string {
    return (process.env.RERUN_AZURE_AUTHORITY || 'https://login.microsoftonline.com').replace(/\/+$/, '')
}

export function azureClient(): { clientId: string; clientSecret: string } | null {
    const clientId = process.env.RERUN_AZURE_CLIENT_ID
    const clientSecret = process.env.RERUN_AZURE_CLIENT_SECRET
    return clientId && clientSecret ? { clientId, clientSecret } : null
}

export function isAzureSignInOffered(): boolean {
    return azureClient() !== null
}

export const azureTokenEndpoint = () => `${azureAuthority()}/organizations/oauth2/v2.0/token`

export function azureCallbackUrl(req: Request): string {
    return `${requestOrigin(req.headers)}${AZURE_COOKIE_PATH}/callback`
}

// Who started the sign-in: the callback and every set-up call afterwards check it is still them.
export type AzureSignInOwner = { workspaceId: number; userId: string }

type SignInContext = AzureSignInOwner & { verifier: string; redirectUri: string }

export function azureAuthorizeUrl(clientId: string, redirectUri: string, challenge: string, state: string): string {
    const params = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri, response_mode: 'query', scope: `${ARM_SCOPE} openid profile`, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' })
    return `${azureAuthority()}/organizations/oauth2/v2.0/authorize?${params.toString()}`
}

// Where the admin of a tenant that holds user consent back approves Rerun for everyone.
export function azureAdminConsentUrl(clientId: string): string {
    return `${azureAuthority()}/organizations/adminconsent?client_id=${encodeURIComponent(clientId)}`
}

export function withSignInContext(res: NextResponse, state: string, ctx: SignInContext): NextResponse {
    return setContextCookie(res, { name: STATE_COOKIE_PREFIX + state, value: sealContext(ctx), path: AZURE_COOKIE_PATH })
}

export function signInContextCookieName(state: string): string {
    return STATE_COOKIE_PREFIX + state
}

export function openSignInContext(raw: string): SignInContext {
    return openContext<SignInContext>(raw)
}

type SealedToken = AzureSignInOwner & { token: string; exp: number }

// An ARM token carries the groups of whoever signed in: sealed, it outgrows the 4096 bytes a browser
// keeps of one cookie for an admin in a few dozen groups, and the browser drops it without a word. It
// is cut into pieces under that size, read back in order. Three at most: with the session's own
// cookies, more would pass the 16 KB of headers Node takes, and every set-up call would answer 431.
const PIECE_BYTES = 3800
const MAX_PIECES = 3

const pieceName = (index: number) => `${TOKEN_COOKIE}.${index}`

export function withArmToken(res: NextResponse, owner: AzureSignInOwner, token: string, expiresAt: number | undefined): NextResponse {
    const ttl = Math.max(60_000, Math.min(TOKEN_TTL_MS, (expiresAt ?? Date.now() + TOKEN_TTL_MS) - Date.now() - 5 * 60_000))
    const sealed = sealPrivate({ ...owner, token }, ttl)
    const pieces = Array.from({ length: Math.ceil(sealed.length / PIECE_BYTES) }, (_, index) => sealed.slice(index * PIECE_BYTES, (index + 1) * PIECE_BYTES))
    if (pieces.length > MAX_PIECES) throw new AppError('azureSignInFailed')
    pieces.forEach((piece, index) => res.cookies.set(pieceName(index), piece, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: AZURE_COOKIE_PATH, maxAge: Math.floor(ttl / 1000) }))
    // A shorter token than the last sign-in's must not be read with that one's tail.
    for (let index = pieces.length; index < MAX_PIECES; index++) res.cookies.delete({ name: pieceName(index), path: AZURE_COOKIE_PATH })
    return res
}

export function withoutArmToken(res: NextResponse): NextResponse {
    for (let index = 0; index < MAX_PIECES; index++) res.cookies.delete({ name: pieceName(index), path: AZURE_COOKIE_PATH })
    return res
}

// The token of the sign-in this same person started for this same workspace, or a refusal that sends
// them back to the Microsoft step. `cookie` reads one cookie of the request by its name.
export function armTokenOf(cookie: (name: string) => string | undefined, owner: AzureSignInOwner): string {
    const pieces: string[] = []
    for (let index = 0; index < MAX_PIECES; index++) {
        const piece = cookie(pieceName(index))
        if (!piece) break
        pieces.push(piece)
    }
    let sealed: SealedToken
    try {
        sealed = openPrivate<SealedToken>(pieces.join(''), 'Azure sign-in')
    } catch {
        throw new AppError('azureSignInExpired')
    }
    if (sealed.workspaceId !== owner.workspaceId || sealed.userId !== owner.userId) throw new AppError('azureSignInExpired')
    return sealed.token
}
