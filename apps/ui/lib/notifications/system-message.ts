import { SYSTEM_SENDER_NAME, systemActionOf, systemMessageActionSchema, type SystemMessage } from '@rerun/contracts'
import type { SystemSender } from '@rerun/ui/inbox'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import type { Database, Json } from '@/app/api/database.types'
import { recipientReason } from '@/lib/notifications/routing'
import { selectMany } from '@/supabase/supabase-helpers'

// A message of the team behind the app to one person (RER-2017). The database reads the same name: its
// policy shows such a row to the person it names, never to the rest of their workspace.
export const SYSTEM_MESSAGE_EVENT = 'system.message'

// Why it reaches them, as `recipients` records it: no setting of theirs mutes it.
export const SYSTEM_MESSAGE_REASON = 'workspace' as const

const SYSTEM_MESSAGE_COLUMNS = ['id', 'message', 'metadata', 'recipients', 'created_at'] as const

// `key` names the message whoever reads it, in whatever language: the same one never reaches a person twice.
const systemMessageMetadataSchema = z.object({ key: z.string(), title: z.string(), action: systemMessageActionSchema.nullable() })
export type SystemMessageMetadata = z.infer<typeof systemMessageMetadataSchema>

export type SystemMessageRow = { id: string; message: string; metadata: Json | null; recipients: Json | null; created_at: string }

export function systemMessageOf(row: SystemMessageRow, userId: string): SystemMessage | null {
    const metadata = systemMessageMetadataSchema.safeParse(row.metadata)
    if (!metadata.success || recipientReason(row.recipients, userId) !== SYSTEM_MESSAGE_REASON) return null
    const { title, action } = metadata.data
    return { id: row.id, title, message: row.message, action, createdAt: row.created_at }
}

const MESSAGES_LISTED = 50

/** The messages waiting for this person in this workspace, newest first. */
export async function selectWaitingSystemMessages(supabase: SupabaseClient<Database>, workspaceId: number, userId: string) {
    const { data, error } = await selectMany(supabase, 'notifications', SYSTEM_MESSAGE_COLUMNS, { workspace_id: workspaceId, event: SYSTEM_MESSAGE_EVENT, read_at: { isNull: true }, recipients: { contains: { [userId]: SYSTEM_MESSAGE_REASON } } }, { column: 'created_at', ascending: false }, MESSAGES_LISTED)
    return { data: data && data.flatMap(row => systemMessageOf(row, userId) ?? []), error }
}

/** Who a message shows as, with its button when it opens something: a screen this version of the app knows, and announcements to read for What's new. */
export function systemSenderOf({ action }: Pick<SystemMessage, 'action'>, hasNews: boolean): SystemSender {
    const known = systemActionOf(action)
    const opens = known && (known.destination !== 'whats_new' || hasNews)
    return { name: SYSTEM_SENDER_NAME, ...(opens && { action: known.label }) }
}
