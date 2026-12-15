import { visibleText } from '@rerun/contracts'
import type { ModelOverride } from '../agents/providers.js'
import type { LoadedAgent } from '../agents/types.js'
import { listMessagesAfter } from '../db/repos/messages.js'
import { getAgent } from '../agents/registry.js'
import { getSession, setCuratedThrough } from '../db/repos/sessions.js'
import type { MessageRow } from '../db/schema.js'
import { logger } from '../lib/logger.js'
import { curate, type Exchange } from './curator.js'

// The curator reads the turns of a conversation a few at a time rather than after each one: every
// call pays its instructions and the memories it compares with again. Every this many turns, or once
// the conversation has been quiet for two minutes, whichever comes first.
export const CURATOR_BATCH_TURNS = 5
export const CURATOR_IDLE_MS = 2 * 60 * 1000
// The latest turns are enough to find what lasts; a conversation never read before starts at its last turn.
const MAX_EXCHANGES = 10
const EXCHANGE_CHARS = 4_000

const clipped = (text: string) => (text.length > EXCHANGE_CHARS ? `${text.slice(0, EXCHANGE_CHARS)} …` : text)

// The turns of `rows`: what the person wrote, and what the coworker answered before the next one.
// `through` is the last answer: a turn still running, its request stored and no answer yet, is left
// for the next pass.
function exchangesOf(rows: MessageRow[]): { exchanges: Exchange[]; through: MessageRow | undefined } {
    const exchanges: Exchange[] = []
    let through: MessageRow | undefined
    for (const row of rows) {
        const text = visibleText(JSON.parse(row.contentJson), '\n').trim()
        if (row.role === 'user' && text) exchanges.push({ user: clipped(text), assistant: '' })
        else if (row.role === 'assistant' && text && exchanges.length) {
            const last = exchanges.at(-1)!
            last.assistant = clipped(last.assistant ? `${last.assistant}\n${text}` : text)
            through = row
        }
    }
    return { exchanges: exchanges.filter(exchange => exchange.assistant), through }
}

// `again`: a turn ended while a pass was running, and waits for the next.
type Pending = { timer?: ReturnType<typeof setTimeout>; running?: Promise<void>; again?: boolean }
const conversations = new Map<string, Pending>()

// Where the curator stopped. An empty mark is the start of a conversation it has read from its first turn.
type Mark = { id: string; createdAt: string }
const FROM_THE_START: Mark = { id: '', createdAt: '' }

function markOf(session: { curatedThroughId: string | null; curatedThroughAt: string | null } | undefined): Mark | undefined {
    return session && session.curatedThroughId !== null && session.curatedThroughAt !== null ? { id: session.curatedThroughId, createdAt: session.curatedThroughAt } : undefined
}

async function curateConversation(stale: LoadedAgent, sessionId: string, override: ModelOverride | undefined): Promise<void> {
    // Read again: the memory may have been switched off, or the coworker deleted, since the turn.
    const agent = await getAgent(stale.id).catch(() => undefined)
    if (!agent?.config.selfImprovement.autoMemory) return
    const marker = markOf(await getSession(agent.id, sessionId))
    const { exchanges, through } = exchangesOf(await listMessagesAfter(agent.id, sessionId, marker))
    if (!through) return
    await curate(agent, exchanges.slice(-MAX_EXCHANGES), override)
    await setCuratedThrough(agent.id, sessionId, { id: through.id, createdAt: through.createdAt })
}

function run(key: string, pending: Pending, agent: LoadedAgent, sessionId: string, override: ModelOverride | undefined): void {
    if (pending.timer) clearTimeout(pending.timer)
    pending.timer = undefined
    if (pending.running) {
        pending.again = true
        return
    }
    pending.running = curateConversation(agent, sessionId, override)
        .catch(err => logger.warn({ err, agent: agent.id, session: sessionId }, 'curator failed'))
        .finally(() => {
            pending.running = undefined
            if (pending.again) {
                pending.again = false
                schedule(key, pending, agent, sessionId, override)
            } else if (!pending.timer) conversations.delete(key)
        })
}

function schedule(key: string, pending: Pending, agent: LoadedAgent, sessionId: string, override: ModelOverride | undefined): void {
    if (pending.timer) clearTimeout(pending.timer)
    pending.timer = setTimeout(() => run(key, pending, agent, sessionId, override), CURATOR_IDLE_MS)
    pending.timer.unref?.()
}

/**
 * After a turn: the curator reads the turns not read yet once there are five of them, or two minutes
 * after the last turn. What it has read is marked on the conversation, so a restart loses nothing: the
 * next turn finds the turns still waiting. A conversation never read before starts at its last turn.
 */
export async function curateWhenDue(agent: LoadedAgent, sessionId: string, override: ModelOverride | undefined): Promise<void> {
    if (!agent.config.selfImprovement.autoMemory) return
    const session = await getSession(agent.id, sessionId)
    if (!session) return
    let marker = markOf(session)
    if (!marker) {
        const rows = await listMessagesAfter(agent.id, sessionId)
        const lastRequest = rows.findLastIndex(row => row.role === 'user')
        const before = lastRequest > 0 ? rows[lastRequest - 1] : undefined
        marker = before ? { id: before.id, createdAt: before.createdAt } : FROM_THE_START
        await setCuratedThrough(agent.id, sessionId, marker)
    }
    const waiting = exchangesOf(await listMessagesAfter(agent.id, sessionId, marker)).exchanges.length
    const key = `${agent.id}:${sessionId}`
    const pending = conversations.get(key) ?? {}
    conversations.set(key, pending)
    if (waiting >= CURATOR_BATCH_TURNS) return run(key, pending, agent, sessionId, override)
    if (pending.running) pending.again = true
    else schedule(key, pending, agent, sessionId, override)
}
