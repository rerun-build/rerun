import { and, asc, desc, eq, gte, inArray, isNotNull, like, sql } from 'drizzle-orm'
import type { ModelMessage } from 'ai'
import { buildForkedFromMessage, isContextPart, PROVIDER_SWITCH_ENTRY, readProviderSwitchEntry, visibleText, type ForkedFrom, type MessageAuthor, type ProviderSwitch } from '@rerun/contracts'
import { getSystemDb } from '../systemDb.js'
import { forgetReactions } from './reactions.js'
import { createSession } from './sessions.js'
import { compactionCheckpoints, messages, type MessageRow } from '../schema.js'
import { newId, nowIso } from '../../lib/ids.js'
import { matchTerms, toMatchQuery } from '../../lib/fts.js'

// What was said, which is not everything that carries a `text`: a reasoning part does too, and so
// does the context the engine appends to a user turn. It feeds both the search index and the
// `output` of a run.
export function extractText(content: unknown): string {
    return visibleText(content, ' ')
}

export async function appendMessage(agentId: string, sessionId: string, message: ModelMessage, author?: MessageAuthor): Promise<MessageRow> {
    const row: MessageRow = {
        id: newId(),
        sessionId,
        role: message.role,
        contentJson: JSON.stringify(message.content),
        toolCallsJson: null,
        createdAt: nowIso(),
        authorId: author?.id ?? null,
        authorName: author?.name ?? null,
        authorVia: author?.via ?? null,
    }
    const { db } = await getSystemDb(agentId)
    const insertRow = db.insert(messages).values(row)
    const text = extractText(message.content)
    // One batch is one transaction: a row the index never heard of would be a message no search
    // finds, which its caller cannot even tell since the call failed.
    if (text) await db.batch([insertRow, db.run(sql`INSERT INTO messages_fts(content, message_id) VALUES (${text}, ${row.id})`)])
    else await insertRow
    return row
}

// The replies the model closed its answer with live beside the row, never in `content_json`: the
// history the model reads back must not show them, the chat and a reload must.
export async function setMessageToolCalls(agentId: string, messageId: string, calls: unknown[]): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(messages).set({ toolCallsJson: JSON.stringify(calls) }).where(eq(messages.id, messageId))
}

const SWITCH_ROWS_READ = 50

// The last time this conversation moved between a subscription and a backup, read off the markers
// stored beside its messages. A move after a model that failed is left out: the next turn tries that
// model again, so it says nothing of where the conversation stands.
export async function lastProviderSwitch(agentId: string, sessionId: string): Promise<ProviderSwitch | null> {
    const { db } = await getSystemDb(agentId)
    const rows = await db
        .select({ toolCallsJson: messages.toolCallsJson })
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), like(messages.toolCallsJson, `%"${PROVIDER_SWITCH_ENTRY}"%`)))
        .orderBy(desc(messages.createdAt), desc(sql`rowid`))
        .limit(SWITCH_ROWS_READ)
    for (const row of rows) {
        const entries = row.toolCallsJson ? (JSON.parse(row.toolCallsJson) as unknown[]) : []
        const standing = entries.map(readProviderSwitchEntry).findLast(change => change !== null && change.reason !== 'error')
        if (standing) return standing
    }
    return null
}

export async function listMessages(agentId: string, sessionId: string): Promise<MessageRow[]> {
    const { db } = await getSystemDb(agentId)
    return db.select().from(messages).where(eq(messages.sessionId, sessionId)).orderBy(asc(messages.createdAt), asc(sql`rowid`))
}

// A page of a conversation, and the message the page before it ends on: null once the first message
// is on the page.
export type MessagePage = { messages: MessageRow[]; olderCursor: string | null }

type Position = { createdAt: string; rowid: number }

const ROW_POSITION = sql`(${messages.createdAt}, rowid)`

async function positionOf(agentId: string, sessionId: string, messageId: string): Promise<Position | null> {
    const { db } = await getSystemDb(agentId)
    const [row] = await db
        .select({ createdAt: messages.createdAt, rowid: sql<number>`rowid` })
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), eq(messages.id, messageId)))
        .limit(1)
    return row ?? null
}

async function pageFrom(agentId: string, sessionId: string, start: Position | null, end: Position | null): Promise<MessagePage> {
    const { db } = await getSystemDb(agentId)
    const rows = await db
        .select()
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), start ? sql`${ROW_POSITION} >= (${start.createdAt}, ${start.rowid})` : undefined, end ? sql`${ROW_POSITION} < (${end.createdAt}, ${end.rowid})` : undefined))
        .orderBy(asc(messages.createdAt), asc(sql`rowid`))
    if (!start || rows.length === 0) return { messages: rows, olderCursor: null }
    const [older] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), sql`${ROW_POSITION} < (${start.createdAt}, ${start.rowid})`))
        .limit(1)
    return { messages: rows, olderCursor: older ? rows[0].id : null }
}

// The last `turns` turns before `before` (a message id), or of the whole conversation. A page starts
// on a message of the user, so a tool call never lands on one page and its result on the next: a turn
// longer than a page comes whole. Null when `before` is not a message of this conversation.
export async function listMessageTurns(agentId: string, sessionId: string, turns: number, before?: string): Promise<MessagePage | null> {
    const end = before ? await positionOf(agentId, sessionId, before) : null
    if (before && !end) return null
    const { db } = await getSystemDb(agentId)
    const [start] = await db
        .select({ createdAt: messages.createdAt, rowid: sql<number>`rowid` })
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), eq(messages.role, 'user'), end ? sql`${ROW_POSITION} < (${end.createdAt}, ${end.rowid})` : undefined))
        .orderBy(desc(messages.createdAt), desc(sql`rowid`))
        .limit(1)
        .offset(turns - 1)
    return pageFrom(agentId, sessionId, start ?? null, end)
}

// Everything from a message on, that message included: what a conversation already on screen reads
// again once a run has moved it. Null when the message is no longer there.
export async function listMessagesFrom(agentId: string, sessionId: string, from: string): Promise<MessagePage | null> {
    const start = await positionOf(agentId, sessionId, from)
    if (!start) return null
    return pageFrom(agentId, sessionId, start, null)
}

export async function sessionHoldsMessage(agentId: string, sessionId: string, messageId: string): Promise<boolean> {
    return (await positionOf(agentId, sessionId, messageId)) !== null
}

// The id of a message someone sent in this conversation: the one asked for, or the latest.
export async function sentMessageId(agentId: string, sessionId: string, messageId?: string): Promise<string | null> {
    const { db } = await getSystemDb(agentId)
    const [row] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), eq(messages.role, 'user'), messageId ? eq(messages.id, messageId) : undefined))
        .orderBy(desc(messages.createdAt), desc(sql`rowid`))
        .limit(1)
    return row?.id ?? null
}

// The messages a person sees in the conversation: each message of the user, and each answer, an answer
// being every assistant row that follows a user message (one per step of a run) taken together.
export async function countSessionMessages(agentId: string, sessionId: string): Promise<number> {
    const { client } = await getSystemDb(agentId)
    const { rows } = await client.execute({
        sql: `SELECT COUNT(*) AS shown FROM (
                SELECT role, LAG(role) OVER (ORDER BY created_at, rowid) AS previous
                FROM messages WHERE session_id = ? AND role IN ('user', 'assistant')
              ) WHERE role = 'user' OR previous IS NULL OR previous != 'assistant'`,
        args: [sessionId],
    })
    return Number(rows[0]?.shown ?? 0)
}

export type MessageHit = { id: string; role: string; createdAt: string; authorName: string | null; excerpt: string }

const EXCERPT_REACH = 100

type HitRow = Record<string, unknown>

function hitOf(r: HitRow, excerpt: string): MessageHit {
    return { id: String(r.id), role: String(r.role), createdAt: String(r.created_at), authorName: r.author_name == null ? null : String(r.author_name), excerpt }
}

function excerptAround(text: string, terms: string[]): string {
    const lower = text.toLowerCase()
    const at = Math.min(...terms.map(term => lower.indexOf(term)).filter(index => index >= 0))
    const start = Math.max(0, at - EXCERPT_REACH)
    const end = Math.min(text.length, at + EXCERPT_REACH)
    return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

// What was said in one conversation, compacted away or not: the index holds the visible text of
// every message, never another conversation's. The index cuts words on spaces, so Chinese or
// Japanese, written without them, is found by the words it contains when the index finds nothing.
export async function searchSessionMessages(agentId: string, sessionId: string, query: string, limit: number): Promise<MessageHit[]> {
    const terms = matchTerms(query)
    if (terms.length === 0) return []
    const { client } = await getSystemDb(agentId)
    const matched = await client.execute({
        sql: `SELECT m.id, m.role, m.created_at, m.author_name, snippet(messages_fts, 0, '', '', '…', 32) AS excerpt
              FROM messages_fts f
              JOIN messages m ON m.id = f.message_id
              WHERE messages_fts MATCH ? AND m.session_id = ?
              ORDER BY f.rank LIMIT ?`,
        args: [toMatchQuery(query), sessionId, limit],
    })
    if (matched.rows.length > 0) return matched.rows.map(r => hitOf(r, String(r.excerpt)))
    const contained = await client.execute({
        sql: `SELECT m.id, m.role, m.created_at, m.author_name, f.content
              FROM messages m
              JOIN messages_fts f ON f.message_id = m.id
              WHERE m.session_id = ? AND (${terms.map(() => 'instr(lower(f.content), ?) > 0').join(' OR ')})
              ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`,
        args: [sessionId, ...terms, limit],
    })
    return contained.rows.map(r => hitOf(r, excerptAround(String(r.content), terms)))
}

export type SpokenMessage = { id: string; role: string; createdAt: string; authorName: string | null; text: string }

// A turn stores its tool calls and their results as rows of their own, which say nothing a person
// can read: the neighbours are counted among the messages that carry text. The path is read off the
// row itself, so a message stored as a plain string never has its text parsed as JSON.
const CARRIES_TEXT = sql`(json_type(${messages.contentJson}) = 'text' OR EXISTS (SELECT 1 FROM json_each(${messages.contentJson}) AS part WHERE json_extract(${messages.contentJson}, part.fullkey || '.type') = 'text'))`

function spokenOf(row: MessageRow): SpokenMessage | null {
    const text = extractText(JSON.parse(row.contentJson))
    return text ? { id: row.id, role: row.role, createdAt: row.createdAt, authorName: row.authorName, text } : null
}

// The message and up to `around` messages with text on each side of it. Null when it is not a message
// of this conversation.
export async function readMessageInContext(agentId: string, sessionId: string, messageId: string, around: number): Promise<SpokenMessage[] | null> {
    const position = await positionOf(agentId, sessionId, messageId)
    if (!position) return null
    const { db } = await getSystemDb(agentId)
    const [target] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1)
    const own = spokenOf(target) ?? { id: target.id, role: target.role, createdAt: target.createdAt, authorName: target.authorName, text: '' }
    if (around === 0) return [own]
    const at = sql`(${position.createdAt}, ${position.rowid})`
    const earlier = await db
        .select()
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), sql`${ROW_POSITION} < ${at}`, CARRIES_TEXT))
        .orderBy(desc(messages.createdAt), desc(sql`rowid`))
        .limit(around)
    const later = await db
        .select()
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), sql`${ROW_POSITION} > ${at}`, CARRIES_TEXT))
        .orderBy(asc(messages.createdAt), asc(sql`rowid`))
        .limit(around)
    const spoken = (rows: MessageRow[]) => rows.flatMap(row => spokenOf(row) ?? [])
    return [...spoken(earlier).reverse(), own, ...spoken(later)]
}

export type ForkedConversation = { sessionId: string; text: string; role: 'user' | 'assistant' }

// A new conversation of the coworker that opens on where it came from, then the message copied as
// it was said: its text parts and its author, never its tool calls nor the context the engine added.
// Null when the message is not of this conversation, or says nothing a fork could carry.
export async function forkConversationMessage(agentId: string, sessionId: string, messageId: string, origin: ForkedFrom): Promise<ForkedConversation | null> {
    const { db } = await getSystemDb(agentId)
    const [source] = await db
        .select()
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), eq(messages.id, messageId)))
        .limit(1)
    if (!source || (source.role !== 'user' && source.role !== 'assistant')) return null
    const content: unknown = JSON.parse(source.contentJson)
    const parts = typeof content === 'string' ? [{ type: 'text' as const, text: content }] : Array.isArray(content) ? content.filter(part => part?.type === 'text' && !isContextPart(part)).map(part => ({ type: 'text' as const, text: String(part.text ?? '') })) : []
    const text = extractText(parts)
    if (!text.trim()) return null
    const session = await createSession(agentId, origin.title)
    await appendMessage(agentId, session.id, { role: 'user', content: [{ type: 'text', text: buildForkedFromMessage(origin) }] })
    const author = source.authorId ? { id: source.authorId, ...(source.authorName && { name: source.authorName }), ...(source.authorVia === 'foreman' && { via: 'foreman' as const }) } : undefined
    if (source.role === 'user') await appendMessage(agentId, session.id, { role: 'user', content: parts }, author)
    else await appendMessage(agentId, session.id, { role: 'assistant', content: parts })
    return { sessionId: session.id, text, role: source.role }
}

// Two messages of one turn can share a millisecond, so the insertion order breaks the tie.
export async function lastMessage(agentId: string, sessionId: string): Promise<MessageRow | undefined> {
    const { db } = await getSystemDb(agentId)
    const [row] = await db.select().from(messages).where(eq(messages.sessionId, sessionId)).orderBy(desc(messages.createdAt), desc(sql`rowid`)).limit(1)
    return row
}

export async function lastMessageId(agentId: string, sessionId: string): Promise<string | undefined> {
    return (await lastMessage(agentId, sessionId))?.id
}

export async function deleteMessage(agentId: string, messageId: string): Promise<void> {
    const { db, client } = await getSystemDb(agentId)
    await db.delete(messages).where(eq(messages.id, messageId))
    await client.execute({ sql: 'DELETE FROM messages_fts WHERE message_id = ?', args: [messageId] })
    await forgetReactions(agentId, [messageId])
}

type OrderedRow = { id: string; role: string; createdAt: string }

async function orderedRows(agentId: string, sessionId: string): Promise<OrderedRow[]> {
    const { db } = await getSystemDb(agentId)
    return db.select({ id: messages.id, role: messages.role, createdAt: messages.createdAt }).from(messages).where(eq(messages.sessionId, sessionId)).orderBy(asc(messages.createdAt), asc(sql`rowid`))
}

// A compaction summary that covers a removed message would hand it back to the model, so every
// checkpoint reaching it goes; the next run summarises again from what is left.
async function removeRows(agentId: string, sessionId: string, rows: OrderedRow[]): Promise<string[]> {
    if (rows.length === 0) return []
    const ids = rows.map(row => row.id)
    const earliest = rows.reduce((min, row) => (row.createdAt < min ? row.createdAt : min), rows[0].createdAt)
    const { db, client } = await getSystemDb(agentId)
    await db.delete(messages).where(and(eq(messages.sessionId, sessionId), inArray(messages.id, ids)))
    await client.execute({ sql: `DELETE FROM messages_fts WHERE message_id IN (${ids.map(() => '?').join(', ')})`, args: ids })
    await db.delete(compactionCheckpoints).where(and(eq(compactionCheckpoints.sessionId, sessionId), gte(compactionCheckpoints.throughCreatedAt, earliest)))
    await forgetReactions(agentId, ids)
    return ids
}

// Removes the message and everything written after it: an edited message, or a reply asked again,
// starts the conversation over from there.
export async function truncateSessionFrom(agentId: string, sessionId: string, messageId: string): Promise<string[] | null> {
    const rows = await orderedRows(agentId, sessionId)
    const at = rows.findIndex(row => row.id === messageId)
    if (at < 0) return null
    return removeRows(agentId, sessionId, rows.slice(at))
}

// A message of the user goes alone. A reply goes whole, from the first row the coworker wrote after
// the user's message to the next one: its tool calls and their results never outlive each other.
export async function deleteConversationMessage(agentId: string, sessionId: string, messageId: string): Promise<string[] | null> {
    const rows = await orderedRows(agentId, sessionId)
    const at = rows.findIndex(row => row.id === messageId)
    if (at < 0) return null
    if (rows[at].role === 'user') return removeRows(agentId, sessionId, [rows[at]])
    let start = at
    while (start > 0 && rows[start - 1].role !== 'user') start--
    let end = at + 1
    while (end < rows.length && rows[end].role !== 'user') end++
    return removeRows(agentId, sessionId, rows.slice(start, end))
}

export async function listSessionAuthorIds(agentId: string, sessionId: string): Promise<string[]> {
    const { db } = await getSystemDb(agentId)
    const rows = await db.selectDistinct({ authorId: messages.authorId }).from(messages).where(and(eq(messages.sessionId, sessionId), isNotNull(messages.authorId)))
    return rows.flatMap(row => (row.authorId ? [row.authorId] : []))
}

// The rows after the one a summary covers up to. A run stores its messages within the same
// millisecond more often than not: the row itself marks where the summary stops, its time only
// narrows the read, and a row deleted since falls back on the time alone.
export async function listMessagesAfter(agentId: string, sessionId: string, through?: { id: string; createdAt: string }): Promise<MessageRow[]> {
    const { db } = await getSystemDb(agentId)
    const where = through ? and(eq(messages.sessionId, sessionId), gte(messages.createdAt, through.createdAt)) : eq(messages.sessionId, sessionId)
    const rows = await db.select().from(messages).where(where).orderBy(asc(messages.createdAt), asc(sql`rowid`))
    if (!through) return rows
    const at = rows.findIndex(row => row.id === through.id)
    return at >= 0 ? rows.slice(at + 1) : rows.filter(row => row.createdAt > through.createdAt)
}

export async function collectAssistantText(agentId: string, sessionId: string, from: string, to: string | null): Promise<string> {
    const { db } = await getSystemDb(agentId)
    const rows = await db
        .select()
        .from(messages)
        .where(and(eq(messages.sessionId, sessionId), gte(messages.createdAt, from)))
        .orderBy(asc(messages.createdAt))
    return rows
        .filter(r => r.role === 'assistant' && (!to || r.createdAt <= to))
        .map(r => extractText(JSON.parse(r.contentJson)))
        .filter(Boolean)
        .join('\n')
}
