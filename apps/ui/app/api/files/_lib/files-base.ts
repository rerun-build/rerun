import { resolveRunTarget } from '@/app/api/_services/chat.service'
import { requireWorkspaceConnection } from '@/app/api/_auth/workspace-target'
import type { EngineConnection } from '@/lib/engine/types'

export type FilesBase = { conn: EngineConnection; base: string; path: string }

// The folder a file request reads: a coworker's own (`agentId`), or the shared folder of the
// workspace (`scope=shared`), which carries no id since the session names the engine.
// One file by its path stays open where an organization closed the computer or the Brain: a
// conversation opens what a coworker delivered and sends its attachments this way. Browsing, zipping
// and editing are what those features close.
export async function resolveFilesBase(url: URL): Promise<FilesBase | Response> {
    const path = url.searchParams.get('path')
    const agentId = url.searchParams.get('agentId')
    if (!path) return Response.json({ error: 'Missing path' }, { status: 400 })

    if (agentId) {
        const target = await resolveRunTarget(agentId)
        return { conn: target.conn, base: `/agents/${target.engineAgentId}/files`, path }
    }
    if (url.searchParams.get('scope') === 'shared') {
        return { conn: await requireWorkspaceConnection(), base: '/shared/files', path }
    }
    return Response.json({ error: 'Missing agentId or scope=shared' }, { status: 400 })
}
