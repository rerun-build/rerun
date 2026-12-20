import { requirePermission } from '@/app/api/_auth/permissions'
import { azureAuthorizeUrl, azureCallbackUrl, azureClient, withSignInContext } from '@/lib/azure/entra'
import { refusal, refusalOf } from '@/lib/i18n/action-error'
import { createPkce } from '@/lib/oauth/pkce'
import { requireFeatureContext } from '@/lib/workspace/features.server'
import { NextResponse } from 'next/server'

// Begin the Microsoft sign-in of an admin adding an Azure resource: the authorize URL of Rerun's Entra
// app, the PKCE pair kept in an httpOnly cookie keyed by state for the callback.
export async function POST(req: Request) {
    try {
        await requireFeatureContext('aiProviders')
        const ctx = await requirePermission('ai.providers', 'adminOnlyAiProviders')
        const client = azureClient()
        if (!client) return NextResponse.json(refusal('azureNotConfigured'), { status: 400 })
        const { verifier, challenge, state } = createPkce()
        const redirectUri = azureCallbackUrl(req)
        const res = NextResponse.json({ authorizationUrl: azureAuthorizeUrl(client.clientId, redirectUri, challenge, state) })
        return withSignInContext(res, state, { verifier, redirectUri, workspaceId: ctx.workspace.id, userId: ctx.userId })
    } catch (err) {
        return NextResponse.json(refusalOf(err, 'startOAuthFailed'), { status: 400 })
    }
}
