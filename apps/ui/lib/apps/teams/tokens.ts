import { microsoftCall } from './client'
import { microsoftUrl, requiredTeamsConfig } from './config'

// The tokens of an app acting for itself: Rerun's own in its tenant (it creates the bots), and each
// coworker's bot (it writes in Teams, it reads the channels it was added to).

type TokenAnswer = { access_token: string; expires_in: number; refresh_token?: string; id_token?: string }

export const RENEW_BEFORE_MS = 5 * 60_000

const cached = new Map<string, { token: string; expiresAt: number }>()

export async function tokenRequest(tenantId: string, form: Record<string, string>): Promise<TokenAnswer> {
    return microsoftCall<TokenAnswer>({ method: 'POST', url: `${microsoftUrl('login')}/${tenantId}/oauth2/v2.0/token`, form })
}

async function appToken(tenantId: string, clientId: string, clientSecret: string, scope: string): Promise<string> {
    const key = `${tenantId}:${clientId}:${scope}`
    const known = cached.get(key)
    if (known && known.expiresAt > Date.now() + RENEW_BEFORE_MS) return known.token
    const answer = await tokenRequest(tenantId, { grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope })
    cached.set(key, { token: answer.access_token, expiresAt: Date.now() + answer.expires_in * 1000 })
    return answer.access_token
}

const GRAPH_SCOPE = 'https://graph.microsoft.com/.default'
const ARM_SCOPE = 'https://management.azure.com/.default'
const BOT_SCOPE = 'https://api.botframework.com/.default'

export function rerunGraphToken(): Promise<string> {
    const { tenantId, clientId, clientSecret } = requiredTeamsConfig()
    return appToken(tenantId, clientId, clientSecret, GRAPH_SCOPE)
}

export function rerunArmToken(): Promise<string> {
    const { tenantId, clientId, clientSecret } = requiredTeamsConfig()
    return appToken(tenantId, clientId, clientSecret, ARM_SCOPE)
}

export type BotCredentials = { appId: string; clientSecret: string }

// A single-tenant bot asks its own tenant, Rerun's, whichever organization it writes in.
export function botToken({ appId, clientSecret }: BotCredentials): Promise<string> {
    return appToken(requiredTeamsConfig().tenantId, appId, clientSecret, BOT_SCOPE)
}

// Reading a channel is a permission the customer's organization granted: its tenant issues the token.
export function channelReadToken({ appId, clientSecret }: BotCredentials, customerTenantId: string): Promise<string> {
    return appToken(customerTenantId, appId, clientSecret, GRAPH_SCOPE)
}

export function forgetAppTokens(): void {
    cached.clear()
}
