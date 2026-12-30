'use server'

import { z } from 'zod'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { markSystemMessagesRead } from '@/app/api/_services/system-message.service'

const idsSchema = z.array(z.uuid()).max(100)

// The caller's own messages only: the user and the workspace come from the session, never the client.
export async function markSystemMessagesReadAction(ids: string[]): Promise<void> {
    const { userId, workspace } = await requireWorkspaceContext()
    await markSystemMessagesRead(userId, workspace.id, idsSchema.parse(ids))
}
