import { isDeepStrictEqual } from 'node:util'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
    agentKindPolicy,
    agentSharePreviewSchema,
    mapWithConcurrency,
    reportBestEffortFailure,
    shareContents,
    shareExcludePaths,
    templateAgentSchema,
    type AgentArchivePlan,
    type AgentShareContents,
    type AgentShareInclude,
    type AgentSharePlan,
    type AgentSharePreview,
} from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { planAgentArchive } from '@/lib/engine/client'
import { connectorSkillSlugs, readRegistry } from '@/lib/services/registry'
import { appOriginOf } from '@/lib/app-origin'
import { opaqueToken } from '@/lib/opaque-token'
import { selectMany, selectMaybeSingle, selectSingle } from '@/supabase/supabase-helpers'
import { removePrivateFiles, uploadPrivateFile } from '@/lib/storage/private'
import { projectAgent } from '@/lib/templates/archives'
import { resolveAgentConnectors } from '@/lib/templates/connectors'
import { AppError } from '@/lib/i18n/action-error'
import { archiveWarnings, captureAgentArchive, isMissingRoute, staleExportError } from './capture-archive'

// Sending an agent is not publishing one. A share is a transfer to one person behind an
// unguessable token, revocable at any time, and the snapshot it hands over is frozen at creation.
// That is what makes it safe to open to every workspace.

export const AGENT_SHARE_BUCKET = 'agent-shares'
export const AGENT_SHARE_TOKEN_LENGTH = 32

// The origin the app is actually served on, not the hub base URL: that one is where the engine
// reaches the UI from its own host, and in dev each Conductor workspace answers on its own port.
export async function shareUrl(token: string, workspaceId: number): Promise<string> {
    return `${await appOriginOf(workspaceId)}/?share=${token}`
}

// What the form needs to let someone decide: the three buckets priced, and everything about the
// copy that nobody can see once the tarball is closed.
export type { AgentSharePlan } from '@rerun/contracts'

// Neither the Space database (`shared-db/shared.db`) nor the Space files (`shared/`) are in the
// engine's archive roots, so an agent that works out of them arrives amnesiac. Nothing in the plan
// says so, which is exactly why it has to be said here.
const SPACE_DATA_WARNING = 'The Box database and the Box shared files stay here: a copy starts with an empty one.'

async function planFor(supabase: SupabaseClient<Database>, agentRowId: string, workspaceId: number) {
    // The engine id addresses a folder on a box, so it is resolved from the row rather than taken
    // from the caller: a forged one would archive an agent nothing here owns.
    const { data: agent } = await selectSingle(supabase, 'agents', ['name', 'kind', 'engine_agent_id', 'workspace_id'] as const, { id: agentRowId })
    if (!agent || agent.workspace_id !== workspaceId || !agent.engine_agent_id || !agentKindPolicy(agent.kind).shareable) throw new AppError('coworkerNotFound')

    const conn = await getWorkspaceConnection(agent.workspace_id)
    try {
        return { agent, conn, plan: await planAgentArchive(conn, agent.engine_agent_id) }
    } catch (err) {
        throw isMissingRoute(err) ? staleExportError() : err
    }
}

export async function planAgentShare(supabase: SupabaseClient<Database>, agentRowId: string, workspaceId: number): Promise<AgentSharePlan> {
    const { agent, plan } = await planFor(supabase, agentRowId, workspaceId)
    const { data: called, error } = plan.mentions.length > 0 ? await selectMany(supabase, 'agents', ['id'] as const, { workspace_id: workspaceId, handle: plan.mentions }) : { data: [], error: null }
    if (error) reportBestEffortFailure(error, 'coworkers a shared one calls not read')
    return {
        agentName: plan.displayName || agent.name,
        contents: shareContents(plan),
        warnings: [...archiveWarnings(plan, plan.displayName || agent.name), SPACE_DATA_WARNING],
        envKeyCount: plan.envKeys.length,
        mcpAuthCount: plan.mcpAuth.length,
        calls: (called ?? []).map(({ id }) => id),
    }
}

// What the recipient's card shows of the coworker itself, before the names and the dates around it.
type ShareSnapshot = Pick<AgentSharePreview, 'agent' | 'envKeyCount' | 'mcpAuthCount' | 'contents'>

// What tells the cards of one link apart, their faces first.
const previewKey = (index: number) => (index === 0 ? 'agent' : `agent_${index + 1}`)

function snapshotOf(plan: AgentArchivePlan, key: string, connectorSkills: Set<string>): ShareSnapshot {
    // `projectAgent` is the same editorial filter a template card goes through: connector skills
    // dropped, one-shot schedules dropped, disabled webhooks dropped.
    return { agent: projectAgent(plan, key, connectorSkills), envKeyCount: plan.envKeys.length, mcpAuthCount: plan.mcpAuth.length, contents: shareContents(plan) }
}

// An existing link is handed back only while its card still tells the coworker as it is now: one made
// before an app was added would go on showing, and carrying, the coworker without it. Only the
// buckets the link carries count, a memory written since changes nothing for a link without them. The key
// only says where the coworker stood in the link.
export function previewUnchanged(stored: unknown, fresh: ShareSnapshot, include: AgentShareInclude): boolean {
    const parsed = agentSharePreviewSchema.safeParse(stored)
    const current = templateAgentSchema.safeParse(fresh.agent)
    if (!parsed.success || !current.success) return false
    const carried = (contents: AgentShareContents) => (Object.keys(include) as (keyof AgentShareInclude)[]).filter(bucket => include[bucket]).map(bucket => contents[bucket])
    return (
        isDeepStrictEqual({ ...parsed.data.agent, key: '' }, { ...current.data, key: '' }) &&
        parsed.data.envKeyCount === fresh.envKeyCount &&
        parsed.data.mcpAuthCount === fresh.mcpAuthCount &&
        isDeepStrictEqual(carried(parsed.data.contents), carried(fresh.contents))
    )
}

export type CreatedShare = { token: string; url: string; warnings: string[]; reused: boolean }

type CreateShareInput = { agentRowIds: string[]; workspaceId: number; userId: string; include: AgentShareInclude }

type PlannedCoworker = Awaited<ReturnType<typeof planFor>> & { rowId: string; key: string; connectorSkills: Set<string> }

type SentCoworker = { rowId: string; handle: string; preview: AgentSharePreview; archivePath: string; archiveBytes: number; engineCommit: string | null; warnings: string[] }

const PLANS_AT_ONCE = 4

async function planCoworkers(supabase: SupabaseClient<Database>, agentRowIds: string[], workspaceId: number): Promise<PlannedCoworker[]> {
    return mapWithConcurrency([...new Set(agentRowIds)].map((rowId, index) => ({ rowId, index })), PLANS_AT_ONCE, async ({ rowId, index }) => {
        const planned = await planFor(supabase, rowId, workspaceId)
        return { ...planned, rowId, key: previewKey(index), connectorSkills: connectorSkillSlugs(await readRegistry(planned.conn, planned.agent.engine_agent_id as string)) }
    })
}

const REUSE_CANDIDATES = 20

// A capture streams up to 150 MB off the source box, so clicking Share twice on the same coworkers with
// the same answers hands back the link that already exists instead of taking a second snapshot, as long
// as its cards still tell them as they are. Same reflex as `inviteToWorkspaceAction` with a pending
// invitation. Only the newest link of the same coworkers counts: an older one, left alive when one of
// them changed, may sit beside it.
async function liveLinkOf(supabase: SupabaseClient<Database>, planned: PlannedCoworker[], workspaceId: number, include: AgentShareInclude): Promise<string | null> {
    const { data: live } = await selectMany(
        supabase,
        'agent_shares',
        ['id', 'token', 'source_agent_id', 'preview'] as const,
        {
            source_agent_id: planned.map(({ rowId }) => rowId),
            workspace_id: workspaceId,
            revoked_at: { isNull: true },
            include_memories: include.memories,
            include_database: include.database,
            include_files: include.files,
        },
        { column: 'created_at', ascending: false },
        REUSE_CANDIDATES,
    )
    if (!live?.length) return null
    const { data: teammates, error } = await selectMany(supabase, 'agent_share_teammates', ['share_id', 'source_agent_id', 'preview'] as const, { share_id: live.map(({ id }) => id) })
    // Read as nobody, the link of a team would pass for the link of its first coworker.
    if (error || !teammates) throw new Error(error?.message ?? 'The coworkers of the share link could not be read')
    const wanted = new Map(planned.map(coworker => [coworker.rowId, coworker]))
    for (const share of live) {
        const carried = [share, ...teammates.filter(({ share_id }) => share_id === share.id)]
        if (carried.length !== wanted.size || !carried.every(({ source_agent_id }) => source_agent_id && wanted.has(source_agent_id))) continue
        const unchanged = carried.every(({ source_agent_id, preview }) => {
            const { plan, key, connectorSkills } = wanted.get(source_agent_id as string) as PlannedCoworker
            return previewUnchanged(preview, snapshotOf(plan, key, connectorSkills), include)
        })
        return unchanged ? share.token : null
    }
    return null
}

async function sendCoworker(supabase: SupabaseClient<Database>, coworker: PlannedCoworker, archivePath: string, include: AgentShareInclude, sharedBy: string | null): Promise<SentCoworker> {
    const { agent, conn, plan: fullPlan, rowId, key, connectorSkills } = coworker
    const { plan, bytes } = await captureAgentArchive(conn, agent.engine_agent_id as string, shareExcludePaths(fullPlan, include))
    const snapshot = snapshotOf(plan, key, connectorSkills)
    const { connectors } = await resolveAgentConnectors(supabase, [snapshot.agent])
    await uploadPrivateFile(supabase, AGENT_SHARE_BUCKET, archivePath, bytes, 'application/gzip')
    return {
        rowId,
        handle: plan.name,
        preview: { ...snapshot, connectors, include, capturedAt: new Date().toISOString(), sharedBy },
        archivePath,
        archiveBytes: bytes.byteLength,
        engineCommit: plan.engineCommit,
        warnings: archiveWarnings(plan, snapshot.agent.name),
    }
}

// One at a time: an archive is held whole in memory, up to 150 MB. The first that fails stops the link,
// which would otherwise hand over a team with a hole in it.
async function sendCoworkers(supabase: SupabaseClient<Database>, planned: PlannedCoworker[], archivePaths: string[], include: AgentShareInclude, sharedBy: string | null): Promise<SentCoworker[]> {
    const sent: SentCoworker[] = []
    for (const [index, coworker] of planned.entries()) {
        try {
            sent.push(await sendCoworker(supabase, coworker, archivePaths[index], include, sharedBy))
        } catch (err) {
            if (planned.length === 1 || err instanceof AppError) throw err
            console.error('[share] a coworker of a team link could not be packed', coworker.rowId, err)
            throw new AppError('shareCoworkerNotPacked', { name: coworker.plan.displayName || coworker.agent.name })
        }
    }
    return sent
}

async function recordShare(supabase: SupabaseClient<Database>, token: string, [first, ...teammates]: SentCoworker[], { workspaceId, userId, include }: CreateShareInput): Promise<void> {
    const { data: share, error } = await supabase
        .from('agent_shares')
        .insert<Database['public']['Tables']['agent_shares']['Insert']>({
            token,
            workspace_id: workspaceId,
            created_by: userId,
            source_agent_id: first.rowId,
            source_agent_name: first.preview.agent.name,
            source_handle: teammates.length > 0 ? first.handle : null,
            preview: first.preview,
            archive_path: first.archivePath,
            archive_bytes: first.archiveBytes,
            engine_commit: first.engineCommit,
            include_memories: include.memories,
            include_database: include.database,
            include_files: include.files,
        })
        .select('id')
        .single()
    if (error) throw new Error(error.message)
    if (teammates.length === 0) return

    const rows = teammates.map((coworker, index): Database['public']['Tables']['agent_share_teammates']['Insert'] => ({
        share_id: share.id,
        position: index + 2,
        source_agent_id: coworker.rowId,
        source_agent_name: coworker.preview.agent.name,
        source_handle: coworker.handle,
        preview: coworker.preview,
        archive_path: coworker.archivePath,
        archive_bytes: coworker.archiveBytes,
        engine_commit: coworker.engineCommit,
    }))
    const { error: teammatesError } = await supabase.from('agent_share_teammates').insert<Database['public']['Tables']['agent_share_teammates']['Insert']>(rows)
    if (!teammatesError) return
    const { error: undoError } = await supabase.from('agent_shares').delete().eq('id', share.id)
    if (undoError) reportBestEffortFailure(undoError, 'half recorded share link not removed')
    throw new Error(teammatesError.message)
}

export async function createAgentShare(supabase: SupabaseClient<Database>, input: CreateShareInput): Promise<CreatedShare> {
    const { agentRowIds, workspaceId, include } = input
    const planned = await planCoworkers(supabase, agentRowIds, workspaceId)

    const existing = await liveLinkOf(supabase, planned, workspaceId, include)
    if (existing) return { token: existing, url: await shareUrl(existing, workspaceId), warnings: [], reused: true }

    const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['name'] as const, { id: workspaceId })
    const token = opaqueToken(AGENT_SHARE_TOKEN_LENGTH)
    // The token names the objects, so two links never share a path.
    const archivePaths = planned.map((_, index) => `${workspaceId}/${token}${index === 0 ? '' : `-${index + 1}`}.tar.gz`)

    // Read before anything is sent: once the link is recorded, nothing may fail and take its archives away.
    const url = await shareUrl(token, workspaceId)

    try {
        const sent = await sendCoworkers(supabase, planned, archivePaths, include, workspace?.name?.trim() || null)
        await recordShare(supabase, token, sent, input)
        return { token, url, warnings: [...sent.flatMap(({ warnings }) => warnings), SPACE_DATA_WARNING], reused: false }
    } catch (err) {
        await removePrivateFiles(supabase, AGENT_SHARE_BUCKET, archivePaths).catch(cleanup => reportBestEffortFailure(cleanup, 'archives of a failed share link not removed'))
        throw err
    }
}
