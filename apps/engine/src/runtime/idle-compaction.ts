import { env } from '../config/env.js'
import { settledWithin } from '../lib/abort.js'
import { logger } from '../lib/logger.js'
import { chatCacheLifetimeMs } from '../agents/chat-cache-ttl.js'
import { COMPACTION_IDLE_MARGIN_MS, COMPACTION_IDLE_SHARE_OF_CACHE_LIFETIME } from './compaction/config.js'

// A conversation left alone past the lifetime of its cache (five minutes or an hour) is read again in full, at the
// price of a cache write, by its next turn. A few minutes before the cache runs out, the conversation
// is summarised, from that cache, so the next turn starts from the summary. One timer per conversation,
// in memory: a restart forgets them, and the next turn compacts before it starts as it always did.

type Idle = { agentId: string; sessionId: string; timer?: ReturnType<typeof setTimeout>; running?: Promise<void> }

// Each timer holds what its summary needs (the prompt, the tools): enough of them past this many.
const MAX_IDLE_CONVERSATIONS = 200

const conversations = new Map<string, Idle>()
const keyOf = (agentId: string, sessionId: string) => `${agentId}:${sessionId}`

// 3.5 minutes while the conversation's cache lives five, 53 once it lives an hour.
export function idleCompactionDelayMs(agentId: string, sessionId: string): number {
    const seconds = env().RERUN_IDLE_COMPACTION_DELAY_SEC
    return seconds ? seconds * 1000 : Math.round(chatCacheLifetimeMs(agentId, sessionId) * COMPACTION_IDLE_SHARE_OF_CACHE_LIFETIME) - COMPACTION_IDLE_MARGIN_MS
}

/** Summarises the conversation once, `idleCompactionDelayMs` after its last turn, unless another turn comes first. */
export function armIdleCompaction(agentId: string, sessionId: string, compact: () => Promise<void>): void {
    const key = keyOf(agentId, sessionId)
    cancelIdleCompaction(agentId, sessionId)
    const idle: Idle = { agentId, sessionId }
    idle.timer = setTimeout(() => {
        idle.timer = undefined
        idle.running = compact()
            .catch(err => logger.warn({ err, agent: agentId, session: sessionId }, 'summarising an idle conversation failed'))
            .finally(() => {
                if (conversations.get(key) === idle) conversations.delete(key)
            })
    }, idleCompactionDelayMs(agentId, sessionId))
    idle.timer.unref?.()
    conversations.set(key, idle)
    if (conversations.size > MAX_IDLE_CONVERSATIONS) {
        const [oldest] = conversations.values()
        cancelIdleCompaction(oldest!.agentId, oldest!.sessionId)
    }
}

// A turn that starts takes over: the summary it would have read the cache for is no longer needed.
export function cancelIdleCompaction(agentId: string, sessionId: string): void {
    const key = keyOf(agentId, sessionId)
    const idle = conversations.get(key)
    if (!idle?.timer) return
    clearTimeout(idle.timer)
    conversations.delete(key)
}

/** A turn that starts while the conversation is being summarised waits for the summary, `limitMs` at most. */
export async function idleCompactionSettled(agentId: string, sessionId: string, limitMs = 60_000): Promise<void> {
    const running = conversations.get(keyOf(agentId, sessionId))?.running
    if (running) await settledWithin(running, limitMs)
}
