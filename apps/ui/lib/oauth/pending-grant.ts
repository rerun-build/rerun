import 'server-only'
import { toJson } from '@rerun/db/json'
import { z } from 'zod'
import type { Database, Json } from '@/app/api/database.types'
import type { McpTokenBundle } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { randomBytes } from 'node:crypto'
import { drawSignInClaim, GRANT_TTL_MS, readSignInClaim, sameClaimHash, type CallbackGrant, type ConnectTicket, type SignInClaim } from './mobile-ticket'

type PendingInsert = Database['public']['Tables']['oauth_pending_grants']['Insert']
type PendingUpdate = Database['public']['Tables']['oauth_pending_grants']['Update']

// What the callback leaves for the app to finish with: the engine never hears from the callback itself.
// A managed token carries no client secret, nor does an MCP token for a pre-registered client: the
// claim reads the provider's from the environment again. `mcpUrl` names that client, rows parked by
// a hub predating it have none.
export type ParkedSignIn =
    | { kind: 'mcp'; serverName: string; mcpUrl?: string; token: McpTokenBundle }
    | { kind: 'managed'; key: string; provider: string; serverName: string; token: Pick<McpTokenBundle, 'accessToken' | 'refreshToken' | 'expiresAt' | 'scope'>; email?: string }
    | { kind: 'composio'; key: string; connectedAccountId: string; accountLabel?: string }

// A provider that answers `null` for a field it has nothing to put in means the field is absent.
const optionalText = z
    .string()
    .nullish()
    .transform(value => value ?? undefined)
const optionalNumber = z
    .number()
    .nullish()
    .transform(value => value ?? undefined)

// Loose: the token goes on to the engine with whatever else the provider's exchange put in it.
const tokenSchema = z.looseObject({
    accessToken: z.string(),
    refreshToken: optionalText,
    expiresAt: optionalNumber,
    scope: optionalText,
    tokenEndpoint: optionalText,
    clientId: optionalText,
    clientSecret: optionalText,
    hubRefresh: z.boolean().optional(),
    resource: optionalText,
    obtainedAt: optionalNumber,
})

const parkedSignInSchema: z.ZodType<ParkedSignIn> = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('mcp'), serverName: z.string(), mcpUrl: z.string().optional(), token: tokenSchema }),
    z.object({ kind: z.literal('managed'), key: z.string(), provider: z.string(), serverName: z.string(), token: tokenSchema, email: z.string().optional() }),
    z.object({ kind: z.literal('composio'), key: z.string(), connectedAccountId: z.string(), accountLabel: z.string().optional() }),
])

// A payload that does not read as a sign-in is treated as no payload at all.
function readParkedSignIn(payload: Json | null): ParkedSignIn | null {
    const parsed = parkedSignInSchema.safeParse(payload)
    return parsed.success ? parsed.data : null
}

// The hash of the claim the callback drew, kept in the payload next to what it parked.
const claimHashSchema = z.object({ claimHash: z.string() })

function parkedPayload(parked: ParkedSignIn, claimHash: string): Json {
    return toJson({ ...parked, claimHash })
}

// A claimed row stays until it expires, so the ticket that opened it cannot open it again.
const SPENT = 'spent'

const PENDING_COLUMNS = ['jti', 'agent_id', 'workspace_id', 'user_id', 'kind', 'payload', 'expires_at'] as const

const HOST_CLAIM_TTL_MS = 120_000

const SIGN_IN_ALREADY_USED = 'This sign-in link was already used, please retry'
export const SIGN_IN_EXPIRED = 'Sign-in expired, please retry'

// The Composio account of a Vault entry whose sign-in nobody can finish any more.
export type AbandonedVaultAccount = { workspaceId: number; itemId: string; connectedAccountId: string }
// Or of a coworker: Composio keeps it active under the coworker's user, though nothing recorded it.
export type AbandonedComposioAccount = AbandonedVaultAccount | { workspaceId: number; itemId?: undefined; connectedAccountId: string }

export class SignInClaimError extends Error {
    constructor(
        message: string,
        readonly abandoned: AbandonedComposioAccount | null = null,
    ) {
        super(message)
    }
}

// A row parked for a Vault entry names no coworker, and its `key` is the entry's id.
function abandonedComposioAccount(row: { agent_id: string; workspace_id: number; payload: Json | null }): AbandonedComposioAccount | null {
    const parked = readParkedSignIn(row.payload)
    if (parked?.kind !== 'composio') return null
    if (row.agent_id !== '') return { workspaceId: row.workspace_id, connectedAccountId: parked.connectedAccountId }
    return { workspaceId: row.workspace_id, itemId: parked.key, connectedAccountId: parked.connectedAccountId }
}

export async function purgeExpiredGrants(): Promise<AbandonedComposioAccount[]> {
    const { data, error } = await createServiceRoleClient().from('oauth_pending_grants').delete().lt('expires_at', new Date().toISOString()).select('agent_id, workspace_id, payload')
    if (error) throw new Error(error.message)
    return data.flatMap(row => abandonedComposioAccount(row) ?? [])
}

// The ticket is spent as the sign-in starts: a second start on the same ticket finds its row.
export async function openPendingGrant(ticket: ConnectTicket): Promise<void> {
    const { error } = await createServiceRoleClient()
        .from('oauth_pending_grants')
        .insert<PendingInsert>({ jti: ticket.jti, agent_id: ticket.agentId, workspace_id: ticket.workspaceId, user_id: ticket.userId, expires_at: new Date(Date.now() + GRANT_TTL_MS).toISOString() })
    if (error?.code === '23505') throw new Error(SIGN_IN_ALREADY_USED)
    if (error) throw new Error(error.message)
}

// Only the row the start opened, still empty, never claimed and still alive, takes what the provider
// handed over. Answers the claim that finishes it, drawn here.
export async function parkSignIn(grant: CallbackGrant, parked: ParkedSignIn): Promise<SignInClaim> {
    const { claim, claimHash } = drawSignInClaim(grant.jti)
    const { data, error } = await createServiceRoleClient()
        .from('oauth_pending_grants')
        .update<PendingUpdate>({ kind: parked.kind, payload: parkedPayload(parked, claimHash) })
        .eq('jti', grant.jti)
        .eq('agent_id', grant.agentId)
        .is('kind', null)
        .is('payload', null)
        .gt('expires_at', new Date().toISOString())
        .select('jti')
    if (error) throw new Error(error.message)
    if (!data?.length) throw new Error(SIGN_IN_EXPIRED)
    return claim
}

// Parked, or already claimed: either way, what the callback made is someone's now.
export async function holdsParkedSignIn(jti: string): Promise<boolean> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'oauth_pending_grants', ['kind', 'payload'] as const, { jti })
    return Boolean(data?.payload) || data?.kind === SPENT
}

// For a sign-in that comes back to another host: the row is drawn here, once the provider answered,
// and nobody could have known of it before.
export async function parkForHost(owner: { agentId: string; workspaceId: number; userId: string }, parked: ParkedSignIn): Promise<SignInClaim> {
    const jti = randomBytes(16).toString('base64url')
    const { claim, claimHash } = drawSignInClaim(jti)
    const { error } = await createServiceRoleClient()
        .from('oauth_pending_grants')
        .insert<PendingInsert>({ jti, agent_id: owner.agentId, workspace_id: owner.workspaceId, user_id: owner.userId, kind: parked.kind, payload: parkedPayload(parked, claimHash), expires_at: new Date(Date.now() + HOST_CLAIM_TTL_MS).toISOString() })
    if (error) throw new Error(error.message)
    return claim
}

// The app claims with the bearer of the person who started the sign-in, in the workspace the ticket
// named, and the claim the callback drew. A claim that is not the drawn one changes nothing, so no one
// else can spend the right person's sign-in. The drawn claim spends the row either way: a claim by
// anyone else burns it.
export async function claimSignIn(claim: string, claimant: { agentId: string; workspaceId: number; userId: string }): Promise<ParkedSignIn> {
    const given = readSignInClaim(claim)
    if (!given) throw new SignInClaimError(SIGN_IN_EXPIRED)
    const supabase = createServiceRoleClient()
    const { data: row, error } = await selectMaybeSingle(supabase, 'oauth_pending_grants', PENDING_COLUMNS, { jti: given.jti })
    if (error) throw new Error(error.message)
    const drawn = claimHashSchema.safeParse(row?.payload)
    if (!row || row.kind === SPENT || !drawn.success || !sameClaimHash(given.claimHash, drawn.data.claimHash)) throw new SignInClaimError(SIGN_IN_EXPIRED)
    const parked = readParkedSignIn(row.payload)
    const abandoned = abandonedComposioAccount(row)
    const theirs = row.agent_id === claimant.agentId && row.workspace_id === claimant.workspaceId && row.user_id === claimant.userId
    const alive = new Date(row.expires_at).getTime() >= Date.now()
    // Spent by whoever empties it first: a second claim racing this one finds nothing left.
    const { data: spent, error: spendError } = await supabase.from('oauth_pending_grants').update<PendingUpdate>({ kind: SPENT, payload: null }).eq('jti', given.jti).not('payload', 'is', null).select('jti')
    if (spendError) throw new Error(spendError.message)
    if (!spent?.length) throw new SignInClaimError(SIGN_IN_EXPIRED)
    if (!theirs || !parked || !alive) throw new SignInClaimError(SIGN_IN_EXPIRED, abandoned)
    return parked
}
