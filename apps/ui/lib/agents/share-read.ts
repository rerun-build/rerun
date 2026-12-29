import type { SupabaseClient } from '@supabase/supabase-js'
import { agentSharePreviewSchema, reportBestEffortFailure, type SharedCoworkers } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { isOpaqueToken } from '@/lib/opaque-token'
import { removePrivateFiles } from '@/lib/storage/private'
import { selectAll, selectInBatches, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { AGENT_SHARE_BUCKET, AGENT_SHARE_TOKEN_LENGTH, shareUrl } from './share-create'

// The card is read straight off the frozen `preview` jsonb, never off the source agent's row: a
// rename or a delete on the sender's side must not rewrite what was already sent.
export async function readAgentShare(supabase: SupabaseClient<Database>, token: string): Promise<SharedCoworkers | null> {
    // Checked before the query so an enumeration attempt costs nothing, and so a malformed token
    // and a revoked one are indistinguishable from outside.
    if (!isOpaqueToken(token, AGENT_SHARE_TOKEN_LENGTH)) return null

    const { data: share } = await selectMaybeSingle(supabase, 'agent_shares', ['id', 'preview', 'revoked_at'] as const, { token })
    if (!share || share.revoked_at) return null

    const { data: teammates } = await selectMany(supabase, 'agent_share_teammates', ['preview'] as const, { share_id: share.id }, { column: 'position' })
    const parsed = agentSharePreviewSchema.array().safeParse([share, ...(teammates ?? [])].map(({ preview }) => preview))
    return parsed.success && teammates ? { coworkers: parsed.data, sharedBy: parsed.data[0].sharedBy } : null
}

export type WorkspaceShare = {
    id: string
    url: string
    // The coworkers the link was made from, `agentId` null once one has been deleted. Each name is the
    // one frozen at share time, so a rename since then does not rewrite what was sent.
    coworkers: { agentId: string | null; name: string }[]
    createdAt: string
    installCount: number
    include: { memories: boolean; database: boolean; files: boolean }
}

export async function listWorkspaceShares(supabase: SupabaseClient<Database>, workspaceId: number): Promise<WorkspaceShare[]> {
    const columns = ['id', 'token', 'source_agent_id', 'source_agent_name', 'created_at', 'install_count', 'include_memories', 'include_database', 'include_files'] as const
    const { data } = await selectAll(supabase, 'agent_shares', columns, { workspace_id: workspaceId, revoked_at: { isNull: true } }, { column: 'created_at', ascending: false })
    const rows = data ?? []
    const { data: teammates, error } = await selectInBatches(
        rows.map(({ id }) => id),
        ids => selectMany(supabase, 'agent_share_teammates', ['share_id', 'source_agent_id', 'source_agent_name'] as const, { share_id: ids }, { column: 'position' }),
    )
    if (error) throw error

    return await Promise.all(
        rows.map(async row => ({
            id: row.id,
            url: await shareUrl(row.token, workspaceId),
            coworkers: [row, ...(teammates ?? []).filter(({ share_id }) => share_id === row.id)].map(({ source_agent_id, source_agent_name }) => ({ agentId: source_agent_id, name: source_agent_name })),
            createdAt: row.created_at,
            installCount: row.install_count,
            include: { memories: row.include_memories, database: row.include_database, files: row.include_files },
        })),
    )
}

// Revoking has to remove the object too. A row flagged revoked while the tarball stays reachable
// to the service role is a flag, not a revocation, and the whole point of freezing a snapshot is
// that deleting it is the one way to take it back.
export async function revokeAgentShare(supabase: SupabaseClient<Database>, shareId: string, workspaceId: number): Promise<void> {
    const { data: share } = await selectMaybeSingle(supabase, 'agent_shares', ['archive_path', 'workspace_id'] as const, { id: shareId })
    if (!share || share.workspace_id !== workspaceId) throw new Error('Share link not found')
    const { data: teammates, error: teammatesError } = await selectMany(supabase, 'agent_share_teammates', ['archive_path'] as const, { share_id: shareId })
    if (teammatesError) throw new Error(teammatesError.message)

    const { error } = await supabase
        .from('agent_shares')
        .update<Database['public']['Tables']['agent_shares']['Update']>({ revoked_at: new Date().toISOString(), archive_path: '' })
        .eq('id', shareId)
        .eq('workspace_id', workspaceId)
    if (error) throw new Error(error.message)

    const archives = [share, ...(teammates ?? [])].map(({ archive_path }) => archive_path).filter(Boolean)
    await removePrivateFiles(supabase, AGENT_SHARE_BUCKET, archives).catch(err => reportBestEffortFailure(err, 'share archive not removed'))
}
