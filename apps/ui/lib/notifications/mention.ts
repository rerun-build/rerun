import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database, Json } from '@/app/api/database.types'
import { recipientReason } from '@/lib/notifications/routing'
import { selectMany } from '@/supabase/supabase-helpers'

// A teammate's `@` in a conversation: a row for the person mentioned, never news about the run, so
// what reads a session's last word from its notifications leaves it out.
export const MEMBER_MENTIONED_EVENT = 'member.mentioned'

// What a mention row carries for the inbox and the push to read without asking anyone again.
// `conversationId` is the hub's conversation, which a reader opening it marks the mention read by.
export type MentionMetadata = { authorId: string; authorName: string; agentName: string; boxName: string | null; conversationId: string; messageId: string | null }

export function mentionMetadataOf(metadata: Json | null | undefined): MentionMetadata | null {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null
    const { authorId, authorName, agentName, boxName, conversationId, messageId } = metadata
    if (typeof authorId !== 'string' || typeof authorName !== 'string' || typeof agentName !== 'string' || typeof conversationId !== 'string') return null
    return { authorId, authorName, agentName, boxName: typeof boxName === 'string' ? boxName : null, conversationId, messageId: typeof messageId === 'string' ? messageId : null }
}

const MENTION_COLUMNS = ['id', 'agent_id', 'engine_session_id', 'message', 'metadata', 'recipients', 'created_at'] as const

export type MentionRowFields = { id: string; agent_id: string | null; engine_session_id: string | null; message: string; metadata: Json | null; recipients: Json | null; created_at: string }

/** A teammate's `@` waiting in the reader's inbox. */
export type WaitingMention = { id: string; agentId: string; engineSessionId: string | null; message: string; createdAt: string } & MentionMetadata

// Every member who sees the coworker can read the row; only the one it names keeps it.
export function waitingMentionOf(row: MentionRowFields, userId: string): WaitingMention | null {
    const metadata = mentionMetadataOf(row.metadata)
    if (!metadata || !row.agent_id || recipientReason(row.recipients, userId) !== 'mentioned') return null
    return { id: row.id, agentId: row.agent_id, engineSessionId: row.engine_session_id, message: row.message, createdAt: row.created_at, ...metadata }
}

const MENTIONS_LISTED = 50

/** This person's mentions not read yet in this workspace, newest first. */
export async function selectWaitingMentions(supabase: SupabaseClient<Database>, workspaceId: number, userId: string) {
    const { data, error } = await selectMany(supabase, 'notifications', MENTION_COLUMNS, { workspace_id: workspaceId, event: MEMBER_MENTIONED_EVENT, read_at: { isNull: true }, recipients: { contains: { [userId]: 'mentioned' } } }, { column: 'created_at', ascending: false }, MENTIONS_LISTED)
    return { data: data && data.flatMap(row => waitingMentionOf(row, userId) ?? []), error }
}
