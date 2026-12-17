import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { AZURE_COOKIE_PATH, azureAdminConsentUrl, azureClient, azureTokenEndpoint, openSignInContext, signInContextCookieName, withArmToken } from '@/lib/azure/entra'
import { refusal, type ActionRefusal } from '@/lib/i18n/action-error'
import { exchangeManagedCode } from '@/lib/managed/oauth'
import { oauthPopupResponse, popupFailureLabel, popupSuccessLabel } from '@/lib/oauth/popup-result'
import { cookies } from 'next/headers'
import type { NextResponse } from 'next/server'

const CHANNEL = 'azure-oauth'

// Entra's codes for a tenant that keeps the consent to its admin: the admin approves Rerun once.
const NEEDS_ADMIN = /AADSTS(?:65001|90094|90008|90099)\b/

async function popup(result: { ok: true } | ({ ok: false } & ActionRefusal)): Promise<NextResponse> {
    if (result.ok) return oauthPopupResponse({ channel: CHANNEL, message: { type: 'azure-oauth-success' }, label: await popupSuccessLabel() })
    const { ok: _ok, ...failure } = result
    return oauthPopupResponse({ channel: CHANNEL, message: { type: 'azure-oauth-error', ...failure }, label: await popupFailureLabel(failure) })
}

// Where Microsoft sends the admin back: the code becomes an ARM token, sealed in an httpOnly cookie
// the set-up calls read for the next fifty minutes at most, and never stored anywhere else.
export async function GET(req: Request) {
    const url = new URL(req.url)
    const state = url.searchParams.get('state')
    const code = url.searchParams.get('code')
    const raw = state ? (await cookies()).get(signInContextCookieName(state))?.value : undefined
    const finish = async (res: NextResponse) => {
        if (state) res.cookies.delete({ name: signInContextCookieName(state), path: AZURE_COOKIE_PATH })
        return res
    }

    const providerError = url.searchParams.get('error')
    if (providerError) {
        const description = url.searchParams.get('error_description') ?? ''
        const client = azureClient()
        if (NEEDS_ADMIN.test(description) && client) return finish(await popup({ ok: false, ...refusal('azureAdminConsent', { url: azureAdminConsentUrl(client.clientId) }) }))
        return finish(await popup({ ok: false, error: description ? `${providerError}: ${description.split('\n')[0]}` : providerError }))
    }
    if (!code || !state) return finish(await popup({ ok: false, ...refusal('missingCodeOrState') }))
    if (!raw) return finish(await popup({ ok: false, ...refusal('oauthSessionExpired') }))

    try {
        const ctx = openSignInContext(raw)
        const session = await requireWorkspaceContext()
        if (session.workspace.id !== ctx.workspaceId || session.userId !== ctx.userId) return finish(await popup({ ok: false, ...refusal('oauthSessionExpired') }))
        const client = azureClient()
        if (!client) return finish(await popup({ ok: false, ...refusal('azureNotConfigured') }))
        const token = await exchangeManagedCode({ tokenEndpoint: azureTokenEndpoint() }, client.clientId, client.clientSecret, ctx, code)
        return finish(withArmToken(await popup({ ok: true }), { workspaceId: ctx.workspaceId, userId: ctx.userId }, token.accessToken, token.expiresAt))
    } catch (err) {
        console.warn('[azure] sign-in failed:', err instanceof Error ? err.message : err)
        return finish(await popup({ ok: false, ...refusal('azureSignInFailed') }))
    }
}
