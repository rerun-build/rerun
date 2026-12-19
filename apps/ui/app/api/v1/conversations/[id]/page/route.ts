import { readConversationPage } from '@/app/api/_services/conversation.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { messagesForClient } from '@/app/api/v1/_lib/legacy-client'
import { AuthorizationError } from '@/app/api/_auth/ownership'
import { toApiMessages } from '@/lib/chat/engine-history'
import { tailTurnsOf } from '@/lib/chat/transcript-page'
import { refusal } from '@/lib/i18n/action-error'
import { mobileApi, TRANSCRIPT_UPDATED_AT_HEADER } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A conversation read a page at a time, as the web reads it: the app opens on its last turns, reads
// the turns before the first message it holds as the person scrolls up, and only what follows its
// last message of the user once a run moved the conversation. `TRANSCRIPT_UPDATED_AT_HEADER` names the
// version of the conversation the page was read at, as on the whole transcript.
export const GET = apiRoute(mobileApi.getConversationPage, { auth: 'member' }, async ({ params, query, req }) => {
    const read = await readConversationPage(params.id, { before: query.before, from: query.from, turns: tailTurnsOf(new URLSearchParams(query.turns ? { turns: query.turns } : {})) }).catch(err => {
        if (err instanceof AuthorizationError) throw err
        console.error('[api/v1] conversation page unreachable', err)
        throw new ApiError(502, refusal('boxDidNotAnswer'))
    })
    if (!read) throw new ApiError(404, refusal('messageNotFound'))
    const { page, updatedAt, usage } = read
    const body = { messages: messagesForClient(req, toApiMessages(page.messages)), olderCursor: page.olderCursor, from: page.from, ...(page.reactions && { reactions: page.reactions }), usage }
    return Response.json(body, { headers: { 'Cache-Control': 'no-store', ...(updatedAt && { [TRANSCRIPT_UPDATED_AT_HEADER]: updatedAt }) } })
})
