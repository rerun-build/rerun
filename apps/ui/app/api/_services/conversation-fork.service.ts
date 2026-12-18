import { ENGINE_MESSAGE_ID_PREFIX, engineMessageIdOf, messagePreview, type ForkedThread } from '@rerun/contracts'

import type { Actor } from '@/app/api/_auth/access'
import { createSessionRow, getSessionEngineContext } from '@/app/api/_services/chat.service'
import { recordTranscriptEnd } from '@/app/api/_services/session-preview.service'
import { ApiError } from '@/lib/api-error'
import { seedSessionTitle } from '@/lib/chat/session-title'
import { EngineRequestError, forkSessionMessage, supportsMessageFork } from '@/lib/engine/client'
import { copyToShippedForemanRow, nameThreadAfter } from '@/lib/foreman/conversation'
import { refusal } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// A new thread of the same coworker, held by the same member when the conversation is theirs, that
// opens on where it came from and a copy of the message. The conversation it comes from is untouched.
export async function forkConversationMessage(sessionId: string, messageId: string, actor?: Actor): Promise<ForkedThread> {
    const engineMessageId = engineMessageIdOf(messageId)
    const ctx = await getSessionEngineContext(sessionId, actor)
    if (!engineMessageId || !ctx || !ctx.engineSessionId) throw new ApiError(404, refusal('messageNotFound'))
    if (!(await supportsMessageFork(ctx.conn))) throw new ApiError(409, refusal('messageForkEngineOutdated'))

    const { data: origin } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', ['title', 'owner_user_id'] as const, { id: sessionId })
    if (!origin) throw new ApiError(404, refusal('messageNotFound'))

    let forked
    try {
        forked = await forkSessionMessage(ctx.conn, ctx.engineAgentId, ctx.engineSessionId, engineMessageId, { thread: sessionId, title: origin.title })
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) throw new ApiError(404, refusal('messageNotFound'))
        throw err
    }

    // The thread is named and previewed in plain words: a quote, a voice note, files or the markdown
    // of a reply stay in the copy only.
    const seed = messagePreview(forked.text)
    const forkId = await createSessionRow(ctx.agentId, forked.sessionId, seed, null, 'dashboard', 'thread', seed, origin.owner_user_id)
    await recordTranscriptEnd(forkId, [{ id: `${ENGINE_MESSAGE_ID_PREFIX}${forked.sessionId}`, role: forked.role, parts: [{ type: 'text', text: forked.text }] }]).catch(err => console.error('[conversation] could not record the preview of a forked thread', err))
    await copyToShippedForemanRow(forkId)
    if (seed) nameThreadAfter(forkId, seed, ctx.conn.workspaceId)
    return { sessionId: forkId, title: seedSessionTitle(seed) }
}
