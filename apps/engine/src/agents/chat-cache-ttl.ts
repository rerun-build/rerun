import type { PromptCacheTtl } from '@rerun/contracts'

// How long the tail of a conversation is cached, where the engine chooses it (a Claude model through
// the API, OpenRouter or the hub). Two turns in three follow within five minutes (prod, 01-15/12/2026):
// a conversation starts on the five-minute lifetime, which writes at 1.25 times the input where an hour
// costs twice. Once it has paused longer, it moves to the hour and stays there. The system blocks keep
// the hour whatever happens (`caching.ts`): a longer lifetime must come before a shorter one. Everywhere
// else (a CLI, an OpenAI model) the cache keeps its own lifetime, counted here as the hour.
const FIVE_MINUTES_MS = 5 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
// Five minutes from the start of the last request, which began before the turn ended.
const LONG_PAUSE_MS = 4 * 60 * 1000

const MAX_CONVERSATIONS = 5_000
const fiveMinutes = new Set<string>()
const keyOf = (agentId: string, sessionId: string) => `${agentId}:${sessionId}`

function remember(key: string): void {
    fiveMinutes.add(key)
    if (fiveMinutes.size > MAX_CONVERSATIONS) fiveMinutes.delete(fiveMinutes.values().next().value!)
}

type EndedRun = { startedAt: string; finishedAt: string | null }

/** Read off the conversation's runs, so a restart finds it again: one began past four minutes after the one before it ended, or the last one ended that long ago. */
export function pausedLong(runs: readonly EndedRun[], now = Date.now()): boolean {
    const ended = runs.filter(run => run.finishedAt).sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    const pausedBefore = (startedAt: number, previous: EndedRun | undefined) => !!previous?.finishedAt && startedAt - Date.parse(previous.finishedAt) > LONG_PAUSE_MS
    return ended.some((run, i) => pausedBefore(Date.parse(run.startedAt), ended[i - 1])) || pausedBefore(now, ended.at(-1))
}

/** The lifetime of the tail of a chat turn: `pausedLong` when the conversation has had a pause past four minutes. */
export function chatCacheTtl(agentId: string, sessionId: string, pausedLong: boolean): PromptCacheTtl {
    const key = keyOf(agentId, sessionId)
    if (pausedLong) {
        fiveMinutes.delete(key)
        return '1h'
    }
    remember(key)
    return '5m'
}

/** How long the provider keeps the conversation's cache: past it, nothing is lost by changing models. */
export function chatCacheLifetimeMs(agentId: string, sessionId: string): number {
    return fiveMinutes.has(keyOf(agentId, sessionId)) ? FIVE_MINUTES_MS : HOUR_MS
}
