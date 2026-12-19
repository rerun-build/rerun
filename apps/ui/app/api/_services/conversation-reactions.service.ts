import { engineMessageIdOf, isReactionEmoji, ORGANIZATION_AUTHOR_ID, type MessageReaction } from '@rerun/contracts'

import { requireLightSessionActor, type UserActor } from '@/app/api/_auth/access'
import { getSessionEngineContext } from '@/app/api/_services/chat.service'
import { ApiError } from '@/lib/api-error'
import { EngineRequestError, setSessionMessageReaction, supportsMessageReactions } from '@/lib/engine/client'
import { refusal } from '@/lib/i18n/action-error'

// The member's emoji on a message of the conversation, set or taken back, kept by the machine beside the
// message. Staff of the organization react as the organization, the way they write.
export async function setMessageReaction(sessionId: string, messageId: string, reaction: { emoji: string; reacted: boolean }, caller?: UserActor): Promise<MessageReaction[]> {
    if (!isReactionEmoji(reaction.emoji)) throw new ApiError(400, refusal('invalidRequest'))
    const actor = caller ?? (await requireLightSessionActor())
    const engineMessageId = engineMessageIdOf(messageId)
    const ctx = await getSessionEngineContext(sessionId, actor)
    if (!engineMessageId || !ctx || !ctx.engineSessionId) throw new ApiError(404, refusal('messageNotFound'))
    if (!(await supportsMessageReactions(ctx.conn))) throw new ApiError(409, refusal('messageReactionsEngineOutdated'))
    const memberId = actor.organizationStaff ? ORGANIZATION_AUTHOR_ID : actor.userId
    try {
        return await setSessionMessageReaction(ctx.conn, ctx.engineAgentId, ctx.engineSessionId, engineMessageId, { memberId, ...reaction })
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) throw new ApiError(404, refusal('messageNotFound'))
        throw err
    }
}
