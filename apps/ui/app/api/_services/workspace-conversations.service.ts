import { FOREMAN_AGENT_ID, type WorkspaceConversations } from '@rerun/contracts'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { lastMessageOf, reachableAgents } from '@/app/api/_services/conversation.service'
import { readUnseen } from '@/app/api/_services/unseen-conversations.service'
import { byLastUpdate, readConversationsById, readWorkspaceConversations } from '@/lib/chat/workspace-conversations'
import { ensureForemanAgentRow } from '@/lib/foreman/agent-row'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { countedUnseenRuns } from '@/lib/notifications/unseen-runs'
import { createClient } from '@/supabase/server'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// The Home of the app when it lists conversations rather than coworkers: the Classic view's own read, as
// the caller, so its policies decide what they reach. Under « Only when I am needed » a finished run is
// not news: it reads as seen, and a routine's stays out. One marked unread by hand always shows.
export async function listWorkspaceConversations(ctx: WorkspaceContext, { before, limit }: { before?: string; limit?: number } = {}): Promise<WorkspaceConversations> {
    const asCaller = await createClient()
    const [agents, foremanId, unseen] = await Promise.all([
        reachableAgents(ctx),
        workspaceHasChiefOfStaff(ctx.workspace.id).then(has => (has ? ensureForemanAgentRow(createServiceRoleClient(), ctx.workspace.id) : null)),
        readUnseen(ctx),
    ])
    const scope = { coworkerIds: agents.map(agent => agent.id), foreman: foremanId ? { rowId: foremanId, ownerId: ctx.userId } : null }
    const unseenIds = unseen && new Set([...countedUnseenRuns(unseen.runs, unseen.prefs, foremanId), ...unseen.marked].map(row => row.session_id))

    const page = await readWorkspaceConversations(asCaller, scope, { routines: false, before, limit, pinOwner: { workspaceId: ctx.workspace.id, userId: ctx.userId } })
    const listed = new Set(page.rows.map(row => row.id))
    const unlisted = before ? [] : await readConversationsById(asCaller, scope, [...(unseenIds ?? [])].filter(id => !listed.has(id)))

    const conversations = [...page.rows, ...unlisted]
        .filter(row => !(row.agent_id === foremanId && row.kind === 'general'))
        .sort(byLastUpdate)
        .map(row => ({
            id: row.id,
            agentId: row.agent_id === foremanId ? FOREMAN_AGENT_ID : row.agent_id,
            engineSessionId: row.engine_session_id,
            title: row.title,
            status: row.status,
            source: row.source ?? 'dashboard',
            kind: row.kind,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            originAgentName: null,
            ...(unseenIds && { unseen: unseenIds.has(row.id) }),
            lastMessage: lastMessageOf(row, ctx.userId),
        }))
    return { conversations, before: page.before, ...(page.pins && { pins: page.pins }) }
}
