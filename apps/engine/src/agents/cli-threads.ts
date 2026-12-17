import type { Provider } from '@rerun/contracts'

// The thread a CLI session can pick up again: Codex's thread, Antigravity's or Kimi Code's session. Codex keys
// OpenAI's prompt cache on the thread id, so a session that opened a new thread on every message
// never read its prompt from the cache; Antigravity resumes its session without the history being
// sent again. Kept in memory: an engine restart costs one uncached message per session, nothing more.
type CliThread = { threadId: string; connectionId: string; throughMessageId: string }

type ProviderMetadata = Record<string, Record<string, unknown> | undefined> | undefined

// Where each CLI takes the thread to resume, and where it says which thread it ran on.
export function resumeThreadOptions(provider: Provider, threadId: string): Record<string, Record<string, string>> | undefined {
    if (provider === 'codex') return { 'codex-app-server': { threadId } }
    if (provider === 'antigravity') return { antigravity: { sessionId: threadId } }
    if (provider === 'kimi') return { kimi: { sessionId: threadId } }
    return undefined
}

export function cliThreadIdOf(providerMetadata: ProviderMetadata): string | undefined {
    const id = providerMetadata?.['codex-app-server']?.threadId ?? providerMetadata?.antigravity?.sessionId ?? providerMetadata?.kimi?.sessionId
    return typeof id === 'string' && id ? id : undefined
}

const threads = new Map<string, CliThread>()

const keyOf = (agentId: string, sessionId: string) => `${agentId}:${sessionId}`

// `throughMessageId` is the last message the thread itself produced. Anything written after it (a
// turn on another provider, a failed or cancelled run) is history the thread never saw, so the
// session starts a new thread from the full transcript instead.
export function cliThreadToResume(agentId: string, sessionId: string, connectionId: string, lastMessageId: string | undefined): string | undefined {
    const thread = threads.get(keyOf(agentId, sessionId))
    if (!thread || thread.connectionId !== connectionId || thread.throughMessageId !== lastMessageId) return undefined
    return thread.threadId
}

export function rememberCliThread(agentId: string, sessionId: string, thread: CliThread): void {
    threads.set(keyOf(agentId, sessionId), thread)
}

export function forgetCliThread(agentId: string, sessionId: string): void {
    threads.delete(keyOf(agentId, sessionId))
}

export function forgetCliThreadsOf(connectionId: string): void {
    for (const [key, thread] of threads) if (thread.connectionId === connectionId) threads.delete(key)
}

export function cliThreadIdsOf(connectionId: string): Set<string> {
    return new Set([...threads.values()].filter(thread => thread.connectionId === connectionId).map(thread => thread.threadId))
}
