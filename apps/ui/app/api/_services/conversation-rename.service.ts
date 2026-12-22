import { assertSessionInWorkspace, type Actor } from '@/app/api/_auth/access'
import type { Database } from '@/app/api/database.types'
import { conversationTitleOf } from '@/lib/chat/session-title'
import { copyToShippedForemanRow } from '@/lib/foreman/conversation'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// The name a person gives a conversation, shared by everyone who reaches it. General keeps its
// fixed name: the `kind` filter leaves its row untouched, and no row written means nothing renamed.
export async function renameSession(sessionId: string, title: string, actor?: Actor): Promise<boolean> {
    const name = conversationTitleOf(title)
    if (!name) return false
    const session = await assertSessionInWorkspace(sessionId, actor)
    const { data, error } = await createServiceRoleClient().from('sessions').update<Database['public']['Tables']['sessions']['Update']>({ title: name }).eq('id', session.id).eq('kind', 'thread').select('id')
    // Thrown, so a failed write is not answered as General refusing a new name.
    if (error) throw new Error(`Failed to rename session ${session.id}: ${error.message}`)
    if (data?.length) await copyToShippedForemanRow(session.id)
    return !!data?.length
}
