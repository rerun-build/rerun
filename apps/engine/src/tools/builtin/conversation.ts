import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { readMessageInContext, searchSessionMessages, type MessageHit, type SpokenMessage } from '../../db/repos/messages.js'
import type { RunContext } from '../../runtime/context.js'

function speakerOf(message: Pick<MessageHit, 'role' | 'authorName'>): string {
    return message.authorName ? `${message.role} (${message.authorName})` : message.role
}

function hitLine(hit: MessageHit): string {
    return `- [${hit.id}] ${hit.createdAt} ${speakerOf(hit)}: ${hit.excerpt.replace(/\s+/g, ' ')}`
}

function messageBlock(message: SpokenMessage): string {
    return `[${message.id}] ${message.createdAt} ${speakerOf(message)}:\n${message.text || '(no text: tool calls only)'}`
}

// Only the conversation of the run: a coworker talks with several people, and another conversation
// is someone else's.
export function conversationTools(ctx: RunContext): ToolSet {
    return {
        conversation_search: tool({
            description:
                'Search the messages of this conversation, including the earlier turns a compaction replaced with a summary: every message stays stored word for word. Use it before saying you cannot see an earlier message, then read the one you need with conversation_read. Returns the id, time, author and an excerpt of each match.',
            inputSchema: z.object({
                query: z.string().describe('Words the message contains'),
                limit: z.number().int().positive().max(30).default(10),
            }),
            execute: async ({ query, limit }) => {
                const hits = await searchSessionMessages(ctx.agent.id, ctx.sessionId, query, limit)
                if (hits.length === 0) return 'No message of this conversation matches.'
                return hits.map(hitLine).join('\n')
            },
        }),
        conversation_read: tool({
            description: 'Read a message of this conversation word for word, by the id conversation_search gave, with up to `around` messages before and after it. Quote from here rather than from a summary.',
            inputSchema: z.object({
                messageId: z.string(),
                around: z.number().int().min(0).max(5).default(0).describe('Messages to add on each side'),
            }),
            execute: async ({ messageId, around }) => {
                const read = await readMessageInContext(ctx.agent.id, ctx.sessionId, messageId, around)
                if (!read) return `No message ${messageId} in this conversation.`
                return read.map(messageBlock).join('\n\n')
            },
        }),
    }
}
