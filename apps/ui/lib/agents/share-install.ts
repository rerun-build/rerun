import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { ENGINE_CAPABILITY_IMPORT_DROP_COMMANDS, errorMessage } from '@rerun/contracts'
import type { Actor } from '@/app/api/_auth/access'
import type { Database, Json } from '@/app/api/database.types'
import { deriveUniqueHandles, importAgent } from '@/app/api/_services/agent.service'
import { downloadPrivateFile } from '@/lib/storage/private'
import { getEngineHealth, supportsImportDropCommands, supportsImportRenameMentions, type AgentRename } from '@/lib/engine/client'
import { getSpaceConnection } from '@/app/api/_services/space.service'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { isOpaqueToken } from '@/lib/opaque-token'
import type { GridPosition } from '@/lib/board/types'
import { AppError } from '@/lib/i18n/action-error'
import { staleImportError } from './capture-archive'
import { AGENT_SHARE_BUCKET, AGENT_SHARE_TOKEN_LENGTH } from './share-create'

// The mirror of `installTemplate`, for a link and the coworkers it carries. Nothing here opens the
// tarballs: the engine is the only side that does, so the connectors a copy still needs are the ones its
// own registry already declares as needing auth.

// `names` are the ones that landed, in the order of `agentIds`; `inactive`, how many of them wait for a slot.
export type AgentShareInstallOutcome = { agentIds: string[]; names: string[]; inactive: number; failed: { name: string; error: string }[]; warnings: string[] }

type InstallTarget = { workspaceId: number; spaceId: string; actor: Actor; position?: GridPosition }

type CarriedCoworker = { source_agent_name: string; source_handle: string | null; archive_path: string; preview: Json }

type ImportedCoworker = Awaited<ReturnType<typeof importAgent>>

// The handles that change on the way in: a coworker of the link that calls another one calls its copy.
function renamesOf(coworkers: CarriedCoworker[], handles: string[]): AgentRename[] {
    return coworkers.flatMap(({ source_handle }, index) => (source_handle && source_handle !== handles[index] ? [{ from: source_handle, to: handles[index] }] : []))
}

export async function installAgentShare(supabase: SupabaseClient<Database>, token: string, target: InstallTarget): Promise<AgentShareInstallOutcome> {
    if (!isOpaqueToken(token, AGENT_SHARE_TOKEN_LENGTH)) throw new AppError('shareLinkGone')

    const { data: share } = await selectMaybeSingle(supabase, 'agent_shares', ['id', 'archive_path', 'source_agent_name', 'source_handle', 'install_count', 'revoked_at', 'preview'] as const, { token })
    // Revoked, swept, or never real: one message for all three, so the link cannot be used to
    // confirm that something once existed here.
    if (!share || share.revoked_at || !share.archive_path) throw new AppError('shareLinkGone')
    const { data: teammates, error } = await selectMany(supabase, 'agent_share_teammates', ['source_agent_name', 'source_handle', 'archive_path', 'preview'] as const, { share_id: share.id }, { column: 'position' })
    if (error) throw new Error(error.message)
    const coworkers: CarriedCoworker[] = [share, ...(teammates ?? [])]

    // A shared coworker arrives with its routines off and without the servers that start a command, which a
    // box too old to do either would not let it do. A box that did not answer is read again: unreachable, it
    // fails as the import would have, rather than reading as one to update.
    const conn = await getSpaceConnection(target.spaceId)
    if (!(await supportsImportDropCommands(conn)) && !(await getEngineHealth(conn)).capabilities.includes(ENGINE_CAPABILITY_IMPORT_DROP_COMMANDS)) throw new AppError('shareNeedsEngineUpdate')

    const handles = await deriveUniqueHandles(supabase, target.workspaceId, coworkers.map(coworker => coworker.source_agent_name))
    const renames = renamesOf(coworkers, handles)

    const landed: { coworker: CarriedCoworker; result: ImportedCoworker }[] = []
    const failures: { name: string; error: unknown }[] = []
    for (const [index, coworker] of coworkers.entries()) {
        const name = coworker.source_agent_name
        try {
            const archive = await downloadPrivateFile(supabase, AGENT_SHARE_BUCKET, coworker.archive_path)
            // One tile is dropped for the whole link: the first copy takes it, the server finds the others a
            // free cell of the same Box.
            const position = landed.length === 0 ? target.position : undefined
            const result = await importAgent({ archive, name, handle: handles[index], workspaceId: target.workspaceId, spaceId: target.spaceId, actor: target.actor, position, keepRoutinesOff: true, keepWebhooksOff: false, dropCommandServers: true, renames })
            landed.push({ coworker, result })
        } catch (err) {
            if (err instanceof Error && /\/agents\/import failed: 404/.test(err.message)) throw staleImportError()
            // What already landed is real and on the board, so the others still come and this one is named.
            failures.push({ name, error: err })
        }
    }
    if (landed.length === 0) throw failures[0].error

    // Informational only, and deliberately not a gate: the link has no install quota, so a lost
    // race here costs a wrong number on a panel, never a refused install.
    await supabase
        .from('agent_shares')
        .update<Database['public']['Tables']['agent_shares']['Update']>({ install_count: share.install_count + 1 })
        .eq('id', share.id)

    const warnings = installWarnings(landed)
    if (renames.length > 0 && !(await supportsImportRenameMentions(conn))) {
        warnings.push(`Some coworkers got a new handle here (${renames.map(({ from, to }) => `@${from} is @${to}`).join(', ')}) and this workspace's engine is too old to tell the others. Change the handle in the instructions of the coworkers that call them.`)
    }

    return {
        agentIds: landed.map(({ result }) => result.agent.id),
        names: landed.map(({ coworker }) => coworker.source_agent_name),
        inactive: landed.filter(({ result }) => result.agent.disabled_at).length,
        failed: failures.map(({ name, error }) => ({ name, error: errorMessage(error) })),
        warnings,
    }
}

// Counted over the whole link: a team would otherwise repeat the same sentence once per coworker.
function installWarnings(landed: { coworker: CarriedCoworker; result: ImportedCoworker }[]): string[] {
    const imported = landed.map(({ result }) => result.imported)
    const skippedPaths = imported.flatMap(result => result.skippedPaths)
    const triggers = imported.flatMap(result => result.triggers)
    const droppedMcpServers = imported.flatMap(result => result.droppedMcpServers)
    const envKeyCount = imported.reduce((total, result) => total + result.envKeys.length, 0)
    const routines = landed.reduce((total, { coworker }) => total + routineCountOf(coworker.preview), 0)

    const warnings: string[] = []
    // The engine is the only side that opened the tarball, so a refused entry is the one thing the
    // recipient cannot see for themselves.
    if (skippedPaths.length > 0) warnings.push(`${skippedPaths.length} file(s) in the archive were refused (${skippedPaths.slice(0, 3).join(', ')}).`)
    // The copy answers to webhook addresses of its own, and nothing else will say so: the sender's
    // URLs stayed on their box.
    if (triggers.length > 0) warnings.push(`${triggers.length} webhook(s) were created with a new URL each (${triggers.join(', ')}). Read them in the coworker panel and point your services at them.`)
    if (routines > 0) warnings.push(`${routines} routine(s) arrived switched off. Switch on the ones you want in the coworker's Routines.`)
    if (droppedMcpServers.length > 0) warnings.push(`${droppedMcpServers.length} MCP server(s) that start a command on your machine were left out (${droppedMcpServers.slice(0, 3).join(', ')}). Add them again from the coworker panel if you trust them.`)
    if (envKeyCount > 0) warnings.push(`${envKeyCount} API key(s) have to be filled in again before it can run.`)
    return warnings
}

const previewRoutinesSchema = z.object({ agent: z.object({ schedules: z.array(z.unknown()).default([]) }) })

function routineCountOf(preview: unknown): number {
    const parsed = previewRoutinesSchema.safeParse(preview)
    return parsed.success ? parsed.data.agent.schedules.length : 0
}
