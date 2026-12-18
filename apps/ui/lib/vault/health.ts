import type { ConnectionProblem, VaultItemHealth, VaultItemSummary } from '@rerun/contracts'

// What the box last learned about a connection of the Vault (`vaultItemHealthSchema`).
export type VaultEntryHealth = VaultItemHealth

// Saved (the box holds it), authorized (signed in or keyed), connected (its server answered the last
// test), operational (it lists tools and at least one coworker holds it).
export const VAULT_HEALTH_STAGES = ['saved', 'authorized', 'connected', 'operational'] as const
export type VaultHealthStage = (typeof VAULT_HEALTH_STAGES)[number]
// The stages a test checks again: being saved is not something a test finds out.
export type VaultTestStage = Exclude<VaultHealthStage, 'saved'>

// Why a connection stopped at the stage after the last one it reached.
export type VaultHealthBlock =
    | { stage: 'authorized'; reason: 'signedOut' | 'signInRequired' | 'notSetUp' }
    | { stage: 'connected'; reason: 'neverTested' | 'problem'; problem?: ConnectionProblem }
    | { stage: 'operational'; reason: 'noTools' | 'noCoworker' }

// A token that can no longer be refreshed stays listed, so only an entry never signed in has none. A
// Composio or managed sign-in leaves its account on the entry once made: one without it never was (an
// app picked at the phone's onboarding, added to wait for its first sign-in).
export function neverSignedIn(entry: Pick<VaultItemSummary, 'status' | 'oauth' | 'tokens'> & Partial<Pick<VaultItemSummary, 'managed' | 'composio' | 'health'>>): boolean {
    if (entry.status !== 'needs_auth') return false
    if (entry.oauth) return !entry.tokens.includes(entry.oauth.serverName)
    if (entry.composio) return !entry.composio.connectedAccountId
    if (entry.managed) return !entry.managed.accountEmail && !entry.health?.signedInAt
    return false
}

type Entry = Pick<VaultItemSummary, 'status' | 'oauth' | 'tokens' | 'sharedWithAll' | 'agentIds'> & Partial<Pick<VaultItemSummary, 'managed' | 'composio'>> & { health?: VaultEntryHealth }

export type VaultHealthVerdict = { reached: VaultHealthStage; block: VaultHealthBlock | null }

export function vaultHealthOf(entry: Entry): VaultHealthVerdict {
    if (entry.status === 'needs_config') return { reached: 'saved', block: { stage: 'authorized', reason: 'notSetUp' } }
    if (entry.status === 'needs_auth') return { reached: 'saved', block: { stage: 'authorized', reason: neverSignedIn(entry) ? 'signInRequired' : 'signedOut' } }
    const health = entry.health
    if (!health?.testedAt) return { reached: 'authorized', block: { stage: 'connected', reason: 'neverTested' } }
    if (health.problem) return { reached: 'authorized', block: { stage: 'connected', reason: 'problem', problem: health.problem } }
    if (!health.toolCount) return { reached: 'connected', block: { stage: 'operational', reason: 'noTools' } }
    if (!entry.sharedWithAll && entry.agentIds.length === 0) return { reached: 'connected', block: { stage: 'operational', reason: 'noCoworker' } }
    return { reached: 'operational', block: null }
}
