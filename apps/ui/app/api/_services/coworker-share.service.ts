import 'server-only'

import { randomBytes } from 'node:crypto'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { usableCoworkerRow } from '@/app/api/_services/board-agents.service'
import { resolveWorkspaceIdentities } from '@/app/api/_services/members.service'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { workspaceAppUrl } from '@/lib/brand/workspace'
import { buildCoworkerShareStats } from '@/lib/coworker-share/build'
import { cardsOf, coworkerShareStatsSchema, type CoworkerShareStats } from '@/lib/coworker-share/stats'
import { EngineRequestError, readEngineRewind } from '@/lib/engine/client'
import { loadServiceCatalog } from '@/lib/templates/catalog'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { referralCodeFor } from '@rerun/cloud/billing.server'
import { ORGANIZATION_AUTHOR_ID, validTimeZone, type CoworkerShareView, type EngineRewind } from '@rerun/contracts'

type ShareInsert = Database['public']['Tables']['coworker_shares']['Insert']
type ShareUpdate = Database['public']['Tables']['coworker_shares']['Update']

const SHARE_COLUMNS = ['slug', 'workspace_id', 'agent_id', 'created_by', 'published_at', 'stats', 'referral_code'] as const
const AGENT_COLUMNS = ['id', 'name', 'look', 'created_at', 'engine_agent_id', 'workspace_id'] as const
const SLUG_BYTES = 6
const UNIQUE_VIOLATION = '23505'
// A coworker's months add up many rows and move little within a few minutes: the sheet, its cards and
// their pictures share one read.
const ENGINE_TTL_MS = 30 * 60_000
const ENGINE_FAILED_TTL_MS = 5 * 60_000
const ENGINE_KEPT_MAX = 500

type ShareRow = { slug: string; workspace_id: number; agent_id: string; created_by: string | null; published_at: string | null; stats: unknown; referral_code: string | null }

type EngineRead = { rewind: EngineRewind | null; failed: boolean }

const engineReads = new Map<string, { until: number; read: Promise<EngineRead> }>()

async function readEngine(workspaceId: number, engineAgentId: string, from: string): Promise<EngineRead> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (!engine) return { rewind: null, failed: false }
    try {
        return { rewind: await readEngineRewind(engine.conn, { from, to: new Date().toISOString(), agentId: engineAgentId }), failed: false }
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) return { rewind: null, failed: false }
        console.error('[coworker-share] the machine did not give the coworker its numbers', err)
        return { rewind: null, failed: true }
    }
}

// `retryFailed`: a failed read kept from earlier is read again instead of answered as it is.
async function engineNumbers(workspaceId: number, engineAgentId: string, from: string, { retryFailed = false } = {}): Promise<EngineRead> {
    const key = `${workspaceId}:${engineAgentId}`
    const kept = engineReads.get(key)
    if (kept && Date.now() < kept.until) {
        const read = await kept.read
        if (!(retryFailed && read.failed)) return read
    }
    engineReads.delete(key)
    if (engineReads.size >= ENGINE_KEPT_MAX) engineReads.delete(engineReads.keys().next().value!)
    const entry = { until: Number.POSITIVE_INFINITY, read: Promise.resolve<EngineRead>({ rewind: null, failed: false }) }
    entry.read = readEngine(workspaceId, engineAgentId, from).then(read => {
        entry.until = Date.now() + (read.failed ? ENGINE_FAILED_TTL_MS : ENGINE_TTL_MS)
        return read
    })
    engineReads.set(key, entry)
    return entry.read
}

const pageUrl = async (workspaceId: number, slug: string) => `${await workspaceAppUrl(workspaceId)}/c/${slug}`
// The address as the cards print it: no scheme.
const printed = (url: string) => url.replace(/^https?:\/\//, '')

// A member signs with their first name; the team of the organization that runs the workspace with
// its whole brand.
async function ownerName(workspaceId: number, userId: string | null, fallback: string): Promise<string> {
    if (!userId) return fallback
    const identity = (await resolveWorkspaceIdentities(createServiceRoleClient(), workspaceId, [userId])).get(userId)
    if (identity?.id === ORGANIZATION_AUTHOR_ID) return identity.name || fallback
    return identity?.name?.split(/\s+/)[0] || fallback
}

export class CoworkerNumbersUnavailableError extends Error {
    constructor() {
        super('the machine did not give the coworker its numbers')
        this.name = 'CoworkerNumbersUnavailableError'
    }
}

// The coworker's numbers today, as its cards tell them. Whoever shares it signs them. `requireEngine`:
// what is frozen on a public page refuses to go without the machine's numbers, a preview shows zeros.
async function liveStats(share: ShareRow, { requireEngine = false } = {}): Promise<CoworkerShareStats | null> {
    const supabase = createServiceRoleClient()
    const [{ data: agent, error: agentError }, { data: workspace, error: workspaceError }] = await Promise.all([
        selectMaybeSingle(supabase, 'agents', AGENT_COLUMNS, { id: share.agent_id }),
        selectMaybeSingle(supabase, 'workspaces', ['name', 'timezone'] as const, { id: share.workspace_id }),
    ])
    if (agentError) throw agentError
    if (workspaceError) throw workspaceError
    if (!agent || agent.workspace_id !== share.workspace_id) return null
    const [read, owner, link] = await Promise.all([
        agent.engine_agent_id ? engineNumbers(share.workspace_id, agent.engine_agent_id, new Date(agent.created_at).toISOString(), { retryFailed: requireEngine }) : null,
        ownerName(share.workspace_id, share.created_by, workspace?.name ?? ''),
        pageUrl(share.workspace_id, share.slug),
    ])
    if (requireEngine && read?.failed) throw new CoworkerNumbersUnavailableError()
    const engine = read?.rewind ?? null
    const catalog = engine?.apps.length ? await loadServiceCatalog(supabase, engine.apps.map(app => app.slug)) : new Map()
    return buildCoworkerShareStats({
        engine,
        agent: { id: agent.id, name: agent.name, look: agent.look, createdAt: agent.created_at, engineAgentId: agent.engine_agent_id },
        owner,
        services: [...catalog.values()],
        timezone: validTimeZone(workspace?.timezone) ?? 'UTC',
        link: printed(link),
    })
}

// The coworker's share row, taken the first time someone opens its sheet: its address is fixed from then on.
async function shareRowOf(ctx: WorkspaceContext, agentId: string): Promise<ShareRow> {
    await usableCoworkerRow(ctx, agentId)
    const supabase = createServiceRoleClient()
    const { data: existing, error } = await selectMaybeSingle(supabase, 'coworker_shares', SHARE_COLUMNS, { agent_id: agentId })
    if (error) throw error
    if (existing) return existing
    const row = { slug: randomBytes(SLUG_BYTES).toString('base64url'), workspace_id: ctx.workspace.id, agent_id: agentId, created_by: ctx.userId }
    const { error: insertError } = await supabase.from('coworker_shares').insert<ShareInsert>(row)
    if (insertError && insertError.code !== UNIQUE_VIOLATION) throw insertError
    const { data: raced, error: racedError } = await selectMaybeSingle(supabase, 'coworker_shares', SHARE_COLUMNS, { agent_id: agentId })
    if (racedError) throw racedError
    if (!raced) throw new Error(`the share of coworker ${agentId} could not be kept`)
    return raced
}

export class CoworkerShareUnavailableError extends Error {
    constructor() {
        super('the coworker has no cards to share')
        this.name = 'CoworkerShareUnavailableError'
    }
}

// What the share sheet shows: the cards, the page's address and whether it is public.
export async function readCoworkerShare(ctx: WorkspaceContext, agentId: string): Promise<CoworkerShareView> {
    const share = await shareRowOf(ctx, agentId)
    const stats = await liveStats({ ...share, created_by: ctx.userId })
    if (!stats) throw new CoworkerShareUnavailableError()
    return { name: stats.name, link: await pageUrl(share.workspace_id, share.slug), shared: share.published_at !== null, cards: cardsOf(stats) }
}

// Checks the caller reaches the coworker and fixes its address, before a card of it is drawn.
export async function prepareCoworkerShareCard(ctx: WorkspaceContext, agentId: string): Promise<void> {
    await shareRowOf(ctx, agentId)
}

// The numbers a card of the sheet draws, signed by the member who looks at it. Read by the render
// page, which only a query the hub signed opens.
export async function readCoworkerCardStats(workspaceId: number, agentId: string, userId: string): Promise<CoworkerShareStats | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'coworker_shares', SHARE_COLUMNS, { agent_id: agentId })
    if (error) throw error
    if (!data || data.workspace_id !== workspaceId) return null
    return liveStats({ ...data, created_by: userId })
}

// Makes the page public, or refreshes it: the numbers are frozen as they are now, signed by whoever
// shares, with their Refer a friend code when they have one.
export async function shareCoworker(ctx: WorkspaceContext, agentId: string): Promise<string> {
    const share = await shareRowOf(ctx, agentId)
    const [stats, referralCode] = await Promise.all([liveStats({ ...share, created_by: ctx.userId }, { requireEngine: true }), referralCodeFor(ctx.workspace, ctx.authUser)])
    if (!stats) throw new CoworkerShareUnavailableError()
    const { error } = await createServiceRoleClient()
        .from('coworker_shares')
        .update<ShareUpdate>({ published_at: new Date().toISOString(), stats, referral_code: referralCode, created_by: ctx.userId })
        .eq('agent_id', agentId)
    if (error) throw error
    return pageUrl(share.workspace_id, share.slug)
}

// Takes the page down: its address answers no more, and the next share gets a new one.
export async function unshareCoworker(ctx: WorkspaceContext, agentId: string): Promise<void> {
    await usableCoworkerRow(ctx, agentId)
    const { error } = await createServiceRoleClient().from('coworker_shares').delete().eq('agent_id', agentId)
    if (error) throw error
}

export type SharedCoworker = { workspaceId: number; stats: CoworkerShareStats; referralCode: string | null }

// A public page by its slug, as it was frozen when it was shared. null once taken down, or never public.
export async function readSharedCoworker(slug: string): Promise<SharedCoworker | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'coworker_shares', SHARE_COLUMNS, { slug })
    if (error) throw error
    if (!data?.published_at) return null
    const stats = coworkerShareStatsSchema.safeParse(data.stats)
    // The look was checked as an object only: the buddy draws whatever it does not know from the id.
    return stats.success ? { workspaceId: data.workspace_id, stats: stats.data as CoworkerShareStats, referralCode: data.referral_code } : null
}
