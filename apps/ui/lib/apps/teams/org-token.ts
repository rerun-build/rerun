import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { openSecret, sealSecret } from '@/lib/auth/two-step/seal'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { microsoftCall, MicrosoftError } from './client'
import { microsoftUrl, requiredTeamsConfig } from './config'
import { RENEW_BEFORE_MS, tokenRequest } from './tokens'

type Client = SupabaseClient<Database>
type WorkspaceAppUpdate = Database['public']['Tables']['workspace_apps']['Update']

// The sign-in of the customer's Teams admin, sealed in workspace_apps.provider_credentials. It only
// publishes, updates and removes the coworkers' apps in the organization's catalogue: the coworkers already
// in Teams keep working whatever becomes of it. Gone with its organization still named in the row, the
// admin has to sign in again.
export const TEAMS_APP_SLUG = 'teams'

const SIGN_IN_SCOPE = 'https://graph.microsoft.com/AppCatalog.ReadWrite.All https://graph.microsoft.com/User.Read offline_access openid profile'

export class TeamsSignInMissing extends Error {
    constructor(readonly reason: 'none' | 'dead') {
        super(reason === 'none' ? 'No Microsoft sign-in for this workspace' : 'The Microsoft sign-in of this workspace no longer renews')
        this.name = 'TeamsSignInMissing'
    }
}

type StoredSignIn = { refreshToken: string; accessToken: string; expiresAt: number }

const seal = (signIn: StoredSignIn) => sealSecret(JSON.stringify(signIn))
const open = (sealed: string) => JSON.parse(openSecret(sealed)) as StoredSignIn

export function microsoftAuthorizeUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({ client_id: requiredTeamsConfig().clientId, response_type: 'code', response_mode: 'query', redirect_uri: redirectUri, scope: SIGN_IN_SCOPE, state, prompt: 'select_account' })
    return `${microsoftUrl('login')}/organizations/oauth2/v2.0/authorize?${params}`
}

// Read from the token endpoint itself, over TLS: its signature proves nothing more.
function identityOf(idToken: string | undefined): { tenantId: string; domain: string | null } {
    const claims = JSON.parse(Buffer.from(idToken?.split('.')[1] ?? '', 'base64url').toString() || '{}') as { tid?: string; preferred_username?: string }
    if (!claims.tid) throw new Error('Microsoft named no organization')
    return { tenantId: claims.tid, domain: claims.preferred_username?.split('@')[1] ?? null }
}

async function organizationName(accessToken: string): Promise<string | null> {
    const answer = await microsoftCall<{ value?: { displayName?: string }[] }>({ url: `${microsoftUrl('graph')}/v1.0/organization?$select=displayName`, token: accessToken }).catch(() => null)
    return answer?.value?.[0]?.displayName || null
}

type AdminSignIn = { tenantId: string; organization: string; sealed: string }

export async function exchangeSignInCode(code: string, redirectUri: string): Promise<AdminSignIn> {
    const { clientId, clientSecret } = requiredTeamsConfig()
    const answer = await tokenRequest('organizations', { grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, scope: SIGN_IN_SCOPE })
    if (!answer.refresh_token) throw new Error('Microsoft gave no refresh token')
    const { tenantId, domain } = identityOf(answer.id_token)
    return {
        tenantId,
        organization: (await organizationName(answer.access_token)) ?? domain ?? tenantId,
        sealed: seal({ refreshToken: answer.refresh_token, accessToken: answer.access_token, expiresAt: Date.now() + answer.expires_in * 1000 }),
    }
}

// Writes `next` only if the row was not written since `readAt`: a new sign-in that landed meanwhile is kept.
// The sealed tokens are too long to compare in the address of a request.
async function swap(supabase: Client, workspaceId: number, readAt: string, next: string | null): Promise<void> {
    const { error } = await supabase
        .from('workspace_apps')
        .update<WorkspaceAppUpdate>({ provider_credentials: next, updated_at: new Date().toISOString() })
        .eq('workspace_id', workspaceId)
        .eq('app_slug', TEAMS_APP_SLUG)
        .eq('updated_at', readAt)
    if (error) throw new Error(error.message)
}

const SIGN_IN_OVER = ['invalid_grant', 'interaction_required', 'login_required', 'consent_required']

/**
 * A token that publishes in the organization's catalogue. Microsoft keeps a refresh token valid after it is
 * used, so two callers renewing at once lose nothing. The daily task renews them all, which is what keeps
 * an organization nobody touches for months signed in.
 */
export async function orgCatalogToken(supabase: Client, workspaceId: number, { renew = false }: { renew?: boolean } = {}): Promise<{ token: string; tenantId: string }> {
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id', 'provider_credentials', 'updated_at'] as const, { workspace_id: workspaceId, app_slug: TEAMS_APP_SLUG })
    if (error) throw new Error(`Failed to read the Microsoft sign-in of workspace ${workspaceId}: ${error.message}`)
    if (!data?.provider_credentials || !data.provider_team_id) throw new TeamsSignInMissing(data?.provider_team_id ? 'dead' : 'none')
    const { provider_credentials: sealed, provider_team_id: tenantId, updated_at: readAt } = data
    const signIn = open(sealed)
    if (!renew && signIn.expiresAt - Date.now() > RENEW_BEFORE_MS) return { token: signIn.accessToken, tenantId }

    const { clientId, clientSecret } = requiredTeamsConfig()
    try {
        const answer = await tokenRequest(tenantId, { grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: signIn.refreshToken, scope: SIGN_IN_SCOPE })
        await swap(supabase, workspaceId, readAt, seal({ refreshToken: answer.refresh_token ?? signIn.refreshToken, accessToken: answer.access_token, expiresAt: Date.now() + answer.expires_in * 1000 }))
        return { token: answer.access_token, tenantId }
    } catch (err) {
        if (!(err instanceof MicrosoftError) || !SIGN_IN_OVER.includes(err.code)) throw err
        await swap(supabase, workspaceId, readAt, null)
        throw new TeamsSignInMissing('dead')
    }
}
