import { COWORKER_REACTION_ID, type MessageReaction } from '@rerun/contracts'
import { nowIso } from '../../lib/ids.js'
import type { MessageRow } from '../schema.js'
import { getSystemDb } from '../systemDb.js'

type ReactionRow = { message_id: string; emoji: string; member_id: string }

// Each message's emojis in the order they were first set, each with its members in the order they came.
function grouped(rows: ReactionRow[]): Map<string, MessageReaction[]> {
    const byMessage = new Map<string, MessageReaction[]>()
    for (const row of rows) {
        const reactions = byMessage.get(row.message_id) ?? []
        const held = reactions.find(reaction => reaction.emoji === row.emoji)
        if (held) held.memberIds.push(row.member_id)
        else reactions.push({ emoji: row.emoji, memberIds: [row.member_id] })
        byMessage.set(row.message_id, reactions)
    }
    return byMessage
}

async function reactionRows(agentId: string, sql: string, args: string[]): Promise<ReactionRow[]> {
    const { client } = await getSystemDb(agentId)
    const { rows } = await client.execute({ sql: `SELECT message_id, emoji, member_id FROM message_reactions WHERE ${sql} ORDER BY created_at, rowid`, args })
    return rows.map(row => ({ message_id: String(row.message_id), emoji: String(row.emoji), member_id: String(row.member_id) }))
}

export async function messageReactions(agentId: string, messageId: string): Promise<MessageReaction[]> {
    return grouped(await reactionRows(agentId, 'message_id = ?', [messageId])).get(messageId) ?? []
}

// Every reaction of the conversation, by message.
export async function sessionReactions(agentId: string, sessionId: string): Promise<Map<string, MessageReaction[]>> {
    return grouped(await reactionRows(agentId, 'session_id = ?', [sessionId]))
}

// The rows as the conversation reads them, each with who reacted with what. A message nobody reacted to
// carries no field.
export function withReactions(rows: MessageRow[], byMessage: Map<string, MessageReaction[]>): (MessageRow & { reactions?: MessageReaction[] })[] {
    if (byMessage.size === 0) return rows
    return rows.map(row => {
        const reactions = byMessage.get(row.id)
        return reactions ? { ...row, reactions } : row
    })
}

export async function setReaction(agentId: string, sessionId: string, messageId: string, memberId: string, emoji: string, reacted: boolean): Promise<void> {
    const { client } = await getSystemDb(agentId)
    if (reacted) {
        await client.execute({ sql: 'INSERT OR IGNORE INTO message_reactions (message_id, session_id, member_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)', args: [messageId, sessionId, memberId, emoji, nowIso()] })
    } else {
        await client.execute({ sql: 'DELETE FROM message_reactions WHERE message_id = ? AND member_id = ? AND emoji = ?', args: [messageId, memberId, emoji] })
    }
}

export async function forgetReactions(agentId: string, messageIds: string[]): Promise<void> {
    if (messageIds.length === 0) return
    const { client } = await getSystemDb(agentId)
    await client.execute({ sql: `DELETE FROM message_reactions WHERE message_id IN (${messageIds.map(() => '?').join(', ')})`, args: messageIds })
}

export type PersonReaction = { emoji: string; memberId: string; role: string; contentJson: string; authorId: string | null }

const TOLD_REACTIONS_MAX = 20

// The turns that carried the engine's context, where the reactions are told: a card a person opened
// leaves a message no model answered, which told nothing.
const TOLD_TURN = `role = 'user' AND content_json LIKE '%"rerun":{"context":true}%'`

// What people set since the last turn the coworker answered, the latest ones, oldest first. `replaced`
// is a turn about to be stored again: what it told is told once more.
export async function untoldReactions(agentId: string, sessionId: string, replaced = ''): Promise<PersonReaction[]> {
    const { client } = await getSystemDb(agentId)
    const { rows } = await client.execute({
        sql: `SELECT r.emoji, r.member_id, m.role, m.content_json, m.author_id
              FROM message_reactions r JOIN messages m ON m.id = r.message_id
              WHERE r.session_id = ? AND r.member_id <> ? AND r.message_id <> ?
                AND r.created_at >= COALESCE((SELECT MAX(created_at) FROM messages WHERE session_id = ? AND id <> ? AND ${TOLD_TURN}), '')
              ORDER BY r.created_at DESC, r.rowid DESC LIMIT ?`,
        args: [sessionId, COWORKER_REACTION_ID, replaced, sessionId, replaced, TOLD_REACTIONS_MAX],
    })
    return rows.map(row => ({ emoji: String(row.emoji), memberId: String(row.member_id), role: String(row.role), contentJson: String(row.content_json), authorId: row.author_id === null ? null : String(row.author_id) })).reverse()
}
