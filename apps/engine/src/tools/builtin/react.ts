import { COWORKER_REACTION_ID, isReactionEmoji, REACT_TOOL } from '@rerun/contracts'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { sentMessageId } from '../../db/repos/messages.js'
import { setReaction } from '../../db/repos/reactions.js'
import type { RunContext } from '../../runtime/context.js'

// Kept in the list on a call, where nobody would see the emoji: the tools are the start of the cached
// prompt, which a conversation shares between its calls and its written turns.
export function reactTools(ctx: RunContext): ToolSet {
    const noteReaction = ctx.noteReaction
    if (!noteReaction || ctx.agent.config.ephemeral) return {}
    return {
        [REACT_TOOL]: tool({
            description:
                'Set an emoji on a message of the user, shown under it in the chat, the way a person reacts. When an acknowledgement is all a message calls for (a thank you, an ok, good news), react and end your turn without writing anything. It can also go with an answer. Never use it in place of an answer to a question or a request, nor on every message.',
            inputSchema: z.object({
                emoji: z.string().describe('One emoji'),
                messageId: z.string().optional().describe('An earlier message of the user, by the id conversation_search gave. Leave it out for the message you are answering.'),
            }),
            execute: async ({ emoji, messageId }) => {
                if (ctx.onCall) throw new Error('The person is on a call and sees no reaction: say it instead.')
                if (!isReactionEmoji(emoji)) throw new Error('A reaction is exactly one emoji.')
                await ctx.userTurnStored
                const target = await sentMessageId(ctx.agent.id, ctx.sessionId, messageId)
                if (!target) throw new Error(`No message of the user ${messageId ?? ''} in this conversation.`)
                await setReaction(ctx.agent.id, ctx.sessionId, target, COWORKER_REACTION_ID, emoji, true)
                noteReaction(emoji)
                return 'Reaction set. If nothing else is needed, end your turn now, without writing anything.'
            },
        }),
    }
}
