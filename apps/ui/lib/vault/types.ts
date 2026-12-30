import type { VaultItemSummary, VaultOAuthClient } from '@rerun/contracts'

import type { AppConnectionStatus, AppSlug } from '@/lib/apps/types'
import type { ConnectionTest } from '@/lib/services/connection-test'
import type { AuthMethodSummary, ComposioTarget, ManagedTarget, OAuthTarget } from '@/lib/services/types'

// The shapes the Vault's screens read from its services, kept out of the server modules they come from.

export type VaultAddResult =
    | { status: 'installed'; item: VaultItemSummary; test?: ConnectionTest }
    | { status: 'needs_config'; item: VaultItemSummary; authMethods: AuthMethodSummary[]; authMethodId: string }
    | { status: 'needs_auth'; item: VaultItemSummary; oauth?: OAuthTarget; managed?: ManagedTarget; composio?: ComposioTarget }

// `paidApp`: a paid app (LinkedIn Pro, WhatsApp Pro), connected in its own window rather than in the Vault's form.
// `featuredRank`: its place among the apps Rerun puts first, null for the others.
// `needsTeamActivation`: an app only Rerun's team turns on, not turned on for this workspace yet.
// `usagePrice`: an app Rerun pays per call (X), what one unit of it takes off the Rerun credit.
export type VaultCatalogApp = { slug: string; name: string; icon: string | null; category: string; summary: string; multiInstance: boolean; thirdParty: boolean; authMethods: AuthMethodSummary[]; paidApp?: AppSlug; featuredRank?: number | null; needsTeamActivation?: boolean; usagePrice?: VaultUsagePrice }

export type VaultUsagePrice = { operation: 'post'; billedMicros: number }

export type AddVaultMcpInput = {
    name: string
    // A remote server, or a command the box starts.
    url?: string
    // Left out, the engine reads it from the address (`/sse` or not).
    transport?: 'sse' | 'http'
    command?: string
    args?: string[]
    // The linked computer the command starts on, by id; null or left out on add, the workspace's
    // machine. Left out on edit, the server keeps the one it had.
    runsOn?: string | null
    // Headers and environment variables whose values are secrets: kept in the entry's `.env`, the
    // server only names them.
    headers?: Array<{ name: string; value: string }>
    env?: Array<{ name: string; value: string }>
    // Parameters of the address that carry a key (`?api_key=…`): kept in the entry's `.env` like a
    // header, the address only names them.
    query?: Array<{ name: string; value: string }>
    agentIds?: string[]
    // Admins only.
    sharedWithAll?: boolean
    // The OAuth app the person registered at the provider, for a remote server that registers none on
    // its own. Its secret goes to the entry's `.env`; without one the app is public, PKCE alone.
    oauthClient?: VaultOAuthClient
}

export type EditVaultMcpInput = Omit<AddVaultMcpInput, 'agentIds' | 'sharedWithAll' | 'query' | 'oauthClient'>

export type VaultPaidAccount = {
    slug: AppSlug
    name: string
    serviceSlug: string
    connectionId: string
    label: string | null
    status: AppConnectionStatus
    // The hub's ids of the coworkers acting with this account that the caller can see.
    agentIds: string[]
    hiddenAgents: number
    // "Ask before posting" of the account, on the apps that have it.
    askBeforeWriting?: boolean
}
