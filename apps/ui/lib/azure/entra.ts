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

export function azureAuthority(): string {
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

export function withArmToken(res: NextResponse, owner: AzureSignInOwner, token: string, expiresAt: number | undefined): NextResponse {
    const ttl = Math.max(60_000, Math.min(TOKEN_TTL_MS, (expiresAt ?? Date.now() + TOKEN_TTL_MS) - Date.now() - 5 * 60_000))
    res.cookies.set(TOKEN_COOKIE, sealPrivate({ ...owner, token }, ttl), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: AZURE_COOKIE_PATH, maxAge: Math.floor(ttl / 1000) })
    return res
}

export function withoutArmToken(res: NextResponse): NextResponse {
    res.cookies.delete({ name: TOKEN_COOKIE, path: AZURE_COOKIE_PATH })
    return res
}

// The token of the sign-in this same person started for this same workspace, or a refusal that sends
// them back to the Microsoft step.
export function armTokenOf(raw: string | undefined, owner: AzureSignInOwner): string {
    let sealed: SealedToken
    try {
        sealed = openPrivate<SealedToken>(raw, 'Azure sign-in')
    } catch {
        throw new AppError('azureSignInExpired')
    }
    if (sealed.workspaceId !== owner.workspaceId || sealed.userId !== owner.userId) throw new AppError('azureSignInExpired')
    return sealed.token
}

export const ARM_TOKEN_COOKIE = TOKEN_COOKIE
