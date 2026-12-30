// A "managed" service: Rerun is the OAuth client (one app for everyone) AND the API gateway.
// The agent's tool points at a Rerun endpoint (/api/mcp/managed/<provider>), not the third
// party. Rerun runs the authenticated calls server-side, so the user never touches a
// developer console. The OAuth token still lives on the ENGINE token store (never Supabase);
// Rerun only sees it transiently, forwarded per request in the Authorization header.

import type { TokenAuthMethod } from '@rerun/contracts'

export type ManagedToolDef = {
    name: string
    description: string
    inputSchema: Record<string, unknown>
    // Read by the engine before the name: a tool that writes is the one an asking connection holds
    // back until the person said yes.
    annotations?: { readOnlyHint: boolean }
}

// A tool the provider runs itself against the third-party API, given a live access token.
export type ManagedTool = ManagedToolDef & {
    execute: (args: Record<string, unknown>, accessToken: string) => Promise<unknown>
}

// One call as the third party bills it to Rerun, in micro-dollars, before any margin. `operation` names
// it in the ledger and in Usage (`managed.<provider>.<operation>`).
export type ManagedCharge = { operation: string; costMicros: number }

// Whether the workspace's Rerun credit covers a call, and the debit of one that ran: what
// `@rerun/cloud/billing.server` answers on both sides.
export type ManagedCreditVerdict = 'ok' | 'paused' | 'exhausted' | 'closed'

export type ManagedCallCharge = { workspaceId: number; engineAgentId: string | null; provider: string; operation: string; costMicros: number }

// A provider Rerun pays per call and bills on the workspace's Rerun credit.
export type ManagedPricing = {
    // The most the call can cost, from its arguments: the credit has to cover it before it runs.
    estimate: (tool: string, args: Record<string, unknown>) => ManagedCharge | null
    // What it cost once the third party answered, from what came back.
    actual: (tool: string, args: Record<string, unknown>, result: unknown) => ManagedCharge | null
    // The sentence a tool's description gains, given how a cost reads once billed.
    priceNote: (tool: string, billed: (costMicros: number) => string) => string | null
    // The price the catalog shows: one unit of what the app is for.
    headline: ManagedCharge
}

export type ManagedOAuthConfig = {
    authorizationEndpoint: string
    tokenEndpoint: string
    scopes: string[]
    clientIdEnv: string
    clientSecretEnv: string
    // Absent: the secret goes in the form body. X takes it only in a Basic header.
    tokenAuthMethod?: TokenAuthMethod
    // Extra authorize params (e.g. access_type=offline, prompt=consent) needed to obtain a
    // refresh token so the engine can refresh unattended.
    authorizeParams?: Record<string, string>
    // Resolve the connected account's display label (e.g. email) from an access token, so the
    // UI can show "Connected as x@gmail.com". Best-effort.
    accountEmail?: (accessToken: string) => Promise<string | undefined>
}

export type ManagedProvider = {
    id: string
    label: string
    oauth: ManagedOAuthConfig
    tools: ManagedTool[]
    pricing?: ManagedPricing
    // The catalogue row of a provider whose calls are sold on the credit, listed with the paid apps.
    serviceSlug?: string
}

export function toolDefs(provider: ManagedProvider): ManagedToolDef[] {
    return provider.tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, ...(annotations ? { annotations } : {}) }))
}

export function getTool(provider: ManagedProvider, name: string): ManagedTool | undefined {
    return provider.tools.find(t => t.name === name)
}
