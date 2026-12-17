import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { appConnectNeed } from '@/app/api/_auth/permissions'
import { putConnectorToken } from '@/lib/vault/tokens'
import { oauthPopupResponse, popupFailureLabel, popupSuccessLabel } from '@/lib/oauth/popup-result'
import { OAUTH_COOKIE_PATH, OAUTH_COOKIE_PREFIX, type ExchangedToken, type OAuthContext, decodeContext, engineClientSecret, exchangeCode, oauthResource } from '@/lib/mcp-oauth'
import type { McpTokenBundle } from '@/lib/engine/client'
import { appReturnUrl } from '@/lib/oauth/app-return'
import { callbackGrant } from '@/lib/oauth/mobile-ticket'
import { returnToHost, type HostReturn } from '@/lib/oauth/host-sign-in'
import { parkForHost, parkSignIn } from '@/lib/oauth/pending-grant'
import { requireAgentWorkspaceId, requireLightSessionActor, workspaceActor } from '@/app/api/_auth/access'
import { assertCanAdd, vaultContext } from '@/app/api/_services/vault.service'
import { getVaultItem, getVaultOAuthClient, patchVaultItem, putVaultToken } from '@/lib/engine/vault-client'
import { AppError, refusal, refusalOf, type ActionRefusal } from '@/lib/i18n/action-error'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import type { DesktopShellChannel } from '@rerun/contracts'

type CallbackResult = { ok: true; claim?: string } | ({ ok: false } & ActionRefusal)

// `serverName` lets a page holding several Connect buttons tell which server just finished, the
// page then flips the registry entry it holds for it. It is absent when the context could not be
// read, so every listener still hears that failure.
async function htmlResult(result: CallbackResult, serverName?: string): Promise<NextResponse> {
    const target = serverName ? { serverName } : {}
    if (result.ok) return oauthPopupResponse({ channel: 'mcp-oauth', message: { type: 'mcp-oauth-success', ...target }, label: await popupSuccessLabel() })
    const { ok: _ok, ...failure } = result
    return oauthPopupResponse({ channel: 'mcp-oauth', message: { type: 'mcp-oauth-error', ...target, ...failure }, label: await popupFailureLabel(failure) })
}

// `ctx.clientSecret` is only ever a dynamically registered client's, which belongs to that registration
// alone. The secret of a person's own OAuth app is never in it, so never in a parked sign-in either: the
// engine reads it from the entry on every refresh.
function tokenBundle(ctx: OAuthContext, token: ExchangedToken): McpTokenBundle {
    return {
        accessToken: token.accessToken,
        refreshToken: token.refreshToken,
        expiresAt: token.expiresAt,
        scope: token.scope,
        tokenEndpoint: ctx.tokenEndpoint,
        clientId: ctx.clientId,
        clientSecret: ctx.clientSecret,
        ...(ctx.tokenAuthMethod ? { tokenAuthMethod: ctx.tokenAuthMethod } : {}),
        resource: oauthResource(ctx),
        obtainedAt: Date.now(),
    }
}

// The code exchanged with the person's own OAuth app reads its secret from the entry, for this request alone.
async function exchange(ctx: OAuthContext, code: string): Promise<ExchangedToken> {
    if (!ctx.ownClient) return exchangeCode(ctx, code)
    if (!ctx.vault) throw new Error("the person's own OAuth app signs in a Vault entry only")
    const { conn } = await vaultContext(workspaceActor(ctx.vault.workspaceId))
    const own = await getVaultOAuthClient(conn, await getVaultItem(conn, ctx.vault.itemId))
    if (own?.clientId !== ctx.clientId) throw new Error('the OAuth app of this entry changed during the sign-in')
    return exchangeCode({ ...ctx, clientSecret: own.clientSecret }, code)
}

// The Vault entry a sign-in was for, from its own context or from the ticket of an organization's address.
function vaultTargetOf(raw: string | undefined, host: HostReturn | undefined): { itemId: string; workspaceId: number } | null {
    if (host) return host.target.flow === 'mcp' && host.target.vaultItem ? { itemId: host.target.vaultItem, workspaceId: host.workspaceId } : null
    try {
        return raw ? (decodeContext(raw).vault ?? null) : null
    } catch {
        return null
    }
}

// The provider refused a scope a call of the entry was refused for (RER-710): it is forgotten, so the
// next sign-in asks only for what the server lists and the entry can be connected again.
async function forgetRefusedScopes(target: { itemId: string; workspaceId: number }): Promise<ActionRefusal | null> {
    try {
        const { conn } = await vaultContext(workspaceActor(target.workspaceId))
        const item = await getVaultItem(conn, target.itemId)
        if (!item.oauth?.extraScopes?.length) return null
        await patchVaultItem(conn, item.id, { oauth: { serverName: item.oauth.serverName, url: item.oauth.url, ...(item.oauth.client ? { client: item.oauth.client } : {}) } })
        return refusal('extraScopeRefused', { name: item.name })
    } catch (err) {
        console.warn('mcp oauth: the refused scopes of a Vault entry could not be forgotten', err)
        return null
    }
}

function hostReturnOf(raw: string): HostReturn | undefined {
    try {
        return decodeContext(raw).host
    } catch {
        return undefined
    }
}

// OAuth redirect target on our own domain. Exchanges the code for tokens, writes the bundle
// to the engine token store (never Supabase), then messages the opener popup and closes. For the
// app, which has no session here, the bundle is parked instead, for the app to claim with its bearer.
// A pre-registered client's secret is never parked: the claim reads it from the environment again.
export async function GET(req: Request) {
    const url = new URL(req.url)
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    const providerError = url.searchParams.get('error')

    // Only known once the context is decoded, and `finish` is what every exit path goes through.
    let mobile = false
    // The desktop app's channel, when it started the sign-in: where the browser goes back to.
    let desktop: DesktopShellChannel | undefined
    let serverName: string | undefined
    const raw = state ? (await cookies()).get(OAUTH_COOKIE_PREFIX + state)?.value : undefined
    const host = raw ? hostReturnOf(raw) : undefined

    const finish = async (result: CallbackResult): Promise<NextResponse> => {
        const res = host
            ? await returnToHost(host, result.ok ? { ok: true, claim: result.claim ?? '' } : result).catch(() => htmlResult({ ok: false, ...refusal('oauthSessionExpired') }, serverName))
            : mobile
              ? new NextResponse(null, { status: 302, headers: { Location: appReturnUrl(result, desktop) } })
              : await htmlResult(result, serverName)
        if (state) res.cookies.delete({ name: OAUTH_COOKIE_PREFIX + state, path: OAUTH_COOKIE_PATH })
        return res
    }

    if (providerError) {
        const target = providerError === 'invalid_scope' ? vaultTargetOf(raw, host) : null
        const refused = target ? await forgetRefusedScopes(target) : null
        return finish(refused ? { ok: false, ...refused } : { ok: false, error: providerError })
    }
    if (!code || !state) return finish({ ok: false, ...refusal('missingCodeOrState') })

    if (!raw) return finish({ ok: false, ...refusal('oauthSessionExpired') })

    try {
        const ctx = decodeContext(raw)
        mobile = ctx.mobileGrant !== undefined
        serverName = ctx.serverName
        if (host) {
            const token = tokenBundle(ctx, await exchange(ctx, code))
            return finish({ ok: true, claim: await parkForHost(host, { kind: 'mcp', serverName: ctx.serverName, mcpUrl: ctx.mcpUrl, token }) })
        }
        if (ctx.vault) {
            // From the desktop app, the sign-in ends in the system browser, which has no session: the
            // token waits under the grant for the app to claim it with its own.
            const vaultGrant = callbackGrant(ctx)
            if (vaultGrant) {
                desktop = vaultGrant.desktop
                await parkSignIn(vaultGrant, { kind: 'mcp', serverName: ctx.serverName, mcpUrl: ctx.mcpUrl, token: tokenBundle(ctx, await exchange(ctx, code)) })
                return finish({ ok: true, claim: vaultGrant.jti })
            }
            // The member who started it, still allowed to add to this workspace's Vault.
            const actor = await requireLightSessionActor()
            if (actor.workspaceId !== ctx.vault.workspaceId) throw new AppError('signInOtherWorkspace')
            const vaultCtx = await vaultContext(actor)
            await assertCanAdd(actor)
            const token = await exchange(ctx, code)
            await putVaultToken(vaultCtx.conn, ctx.vault.itemId, ctx.serverName, { ...tokenBundle(ctx, token), clientSecret: engineClientSecret({ ...ctx, refreshToken: token.refreshToken }) })
            return finish({ ok: true })
        }
        const grant = callbackGrant(ctx)
        desktop = grant?.desktop
        const workspaceId = grant?.workspaceId ?? (await requireAgentWorkspaceId(ctx.agentId, 'apps.connect', ctx.workspaceId))
        // The session passed `manage` on the coworker's Box just above, or the grant was minted for someone who did.
        const actor = workspaceActor(workspaceId)
        const { conn, engineAgentId } = await resolveAgentTarget(ctx.agentId, appConnectNeed(actor), actor)
        const bundle = tokenBundle(ctx, await exchange(ctx, code))
        if (grant) {
            await parkSignIn(grant, { kind: 'mcp', serverName: ctx.serverName, mcpUrl: ctx.mcpUrl, token: bundle })
            return finish({ ok: true, claim: grant.jti })
        }
        await putConnectorToken(conn, engineAgentId, ctx.serverName, { ...bundle, clientSecret: engineClientSecret({ ...ctx, refreshToken: bundle.refreshToken }) })
        return finish({ ok: true })
    } catch (err) {
        return finish({ ok: false, ...refusalOf(err, 'authorizationFailed') })
    }
}
