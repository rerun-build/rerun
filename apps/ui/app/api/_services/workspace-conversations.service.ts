import { FOREMAN_AGENT_ID, type WorkspaceConversations } from '@rerun/contracts'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { lastMessageOf, reachableAgents } from '@/app/api/_services/conversation.service'
import { readNotificationPrefs } from '@/app/api/_services/notification-prefs.service'
import { byLastUpdate, readConversationsById, readWorkspaceConversations } from '@/lib/chat/workspace-conversations'
import { ensureForemanAgentRow } from '@/lib/foreman/agent-row'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { countedUnseenRuns } from '@/lib/notifications/unseen-runs'
import { createClient } from '@/supabase/server'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// The Home of the app when it lists conversations rather than coworkers: the Classic view's own read, as
// the caller, so its policies decide what they reach. Under « Only when I am needed » a finished run is
// not news: it reads as seen, and a routine's stays out.
export async function listWorkspaceConversations(ctx: WorkspaceContext, { before, limit }: { before?: string; limit?: number } = {}): Promise<WorkspaceConversations> {
    const asCaller = await createClient()
    const [agents, foremanId, unseen, prefs] = await Promise.all([
        reachableAgents(ctx),
        workspaceHasChiefOfStaff(ctx.workspace.id).then(has => (has ? ensureForemanAgentRow(createServiceRoleClient(), ctx.workspace.id) : null)),
        asCaller.rpc('unseen_runs', { p_workspace_id: ctx.workspace.id }),
        readNotificationPrefs(ctx.userId, ctx.workspace.id).catch(() => null),
    ])
    const scope = { coworkerIds: agents.map(agent => agent.id), foreman: foremanId ? { rowId: foremanId, ownerId: ctx.userId } : null }
    const unseenIds = unseen.error || !prefs ? null : new Set(countedUnseenRuns(unseen.data ?? [], prefs, foremanId).map(run => run.session_id))

    const page = await readWorkspaceConversations(asCaller, scope, { routines: false, before, limit })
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
    return { conversations, before: page.before }
}
