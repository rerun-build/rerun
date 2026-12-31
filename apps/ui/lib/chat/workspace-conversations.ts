import { ATTENTION_STATUSES, SCHEDULED_SOURCES, splitConversationPins } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { idChunks } from '@/lib/chat/filed-threads'
import { selectMany, selectMaybeSingle, type Filters } from '@/supabase/supabase-helpers'

const COLUMNS = ['id', 'agent_id', 'engine_session_id', 'title', 'status', 'source', 'kind', 'last_message', 'last_message_from', 'last_message_author_id', 'archived_at', 'created_at', 'updated_at'] as const

export type WorkspaceConversationRow = Pick<Database['public']['Tables']['sessions']['Row'], (typeof COLUMNS)[number]>

// Whose conversations are listed: the coworkers the person reaches, whose conversations are shared, and
// the Chief of Staff, whose ones are each member's own.
export type ConversationListScope = { coworkerIds: readonly string[]; foreman: { rowId: string; ownerId: string } | null }

// `pins`: what the person pinned, in order; null on a page that does not read them.
export type WorkspaceConversationPage = { rows: WorkspaceConversationRow[]; before: string | null; pins: string[] | null }

// A pin is each member's own, in one workspace.
export type ConversationPinOwner = { workspaceId: number; userId: string }

export const WORKSPACE_CONVERSATIONS_PAGE = 50
// The runs of routines listed because they wait on someone.
const WAITING_RUNS_MAX = 50

const NEWEST_FIRST = { column: 'updated_at', ascending: false } as const

function ownersOf({ coworkerIds, foreman }: ConversationListScope) {
    return [...(coworkerIds.length > 0 ? [{ agent_id: [...coworkerIds] }] : []), ...(foreman ? [{ agent_id: foreman.rowId, owner_user_id: foreman.ownerId }] : [])]
}

export const byLastUpdate = (a: WorkspaceConversationRow, b: WorkspaceConversationRow) => Date.parse(b.updated_at) - Date.parse(a.updated_at)

type Filter = Pick<Filters<'sessions'>, 'id' | 'kind' | 'source' | 'status' | 'updated_at'>

async function readRows(supabase: SupabaseClient<Database>, scope: ConversationListScope, filter: Filter, limit: number): Promise<{ rows: WorkspaceConversationRow[]; full: boolean }> {
    const reads = await Promise.all(ownersOf(scope).map(owner => selectMany(supabase, 'sessions', COLUMNS, { ...owner, archived_at: { isNull: true }, ...filter }, NEWEST_FIRST, limit)))
    for (const { error } of reads) if (error) throw error
    return { rows: reads.flatMap(({ data }) => data ?? []), full: reads.some(({ data }) => data?.length === limit) }
}

export async function readConversationsById(supabase: SupabaseClient<Database>, scope: ConversationListScope, ids: readonly string[]): Promise<WorkspaceConversationRow[]> {
    const chunks = await Promise.all(idChunks(ids).map(chunk => readRows(supabase, scope, { id: chunk }, chunk.length)))
    return chunks.flatMap(chunk => chunk.rows)
}

export async function readConversationPins(supabase: SupabaseClient<Database>, { workspaceId, userId }: ConversationPinOwner): Promise<string[]> {
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_members', ['pinned_conversations'] as const, { workspace_id: workspaceId, user_id: userId })
    if (error) throw error
    return data?.pinned_conversations ?? []
}

async function readPinned(supabase: SupabaseClient<Database>, scope: ConversationListScope, owner: ConversationPinOwner): Promise<{ pins: string[]; rows: WorkspaceConversationRow[] }> {
    const pins = await readConversationPins(supabase, owner)
    const { conversationIds, generalAgentIds } = splitConversationPins(pins)
    const coworkerIds = scope.coworkerIds.filter(id => generalAgentIds.includes(id))
    const [threads, generals] = await Promise.all([
        readConversationsById(supabase, scope, conversationIds),
        coworkerIds.length > 0 ? readRows(supabase, { coworkerIds, foreman: null }, { kind: 'general' }, coworkerIds.length).then(({ rows }) => rows) : [],
    ])
    return { pins, rows: [...threads, ...generals] }
}

/**
 * The conversations of every coworker in one list, a page at a time, newest first. Without `routines`, the
 * runs nobody started by hand are left out in the query, or a busy routine would fill the page on its own;
 * the first page still brings those that wait on someone and what `pinOwner` pinned, however old. `before` reads the next page, the
 * row on the edge coming back on both; null once there is nothing older.
 */
export async function readWorkspaceConversations(supabase: SupabaseClient<Database>, scope: ConversationListScope, { routines, before, limit = WORKSPACE_CONVERSATIONS_PAGE, pinOwner }: { routines: boolean; before?: string; limit?: number; pinOwner?: ConversationPinOwner }): Promise<WorkspaceConversationPage> {
    const [page, waiting, pinned] = await Promise.all([
        readRows(supabase, scope, { source: routines ? undefined : { notIn: [...SCHEDULED_SOURCES] }, updated_at: before ? { lte: before } : undefined }, limit),
        routines || before ? null : readRows(supabase, scope, { source: [...SCHEDULED_SOURCES], status: [...ATTENTION_STATUSES] }, WAITING_RUNS_MAX),
        before || !pinOwner ? null : readPinned(supabase, scope, pinOwner),
    ])
    const newest = page.rows.sort(byLastUpdate)
    const kept = newest.slice(0, limit)
    const hasOlder = page.full || newest.length > limit
    const rows = new Map([...kept, ...(waiting?.rows ?? []), ...(pinned?.rows ?? [])].map(row => [row.id, row]))
    return { rows: [...rows.values()].sort(byLastUpdate), before: hasOlder ? (kept.at(-1)?.updated_at ?? null) : null, pins: pinned?.pins ?? null }
}
