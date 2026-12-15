// The text of each page the browser read in a conversation, to send only what changed when the same
// page is read again. An earlier read stays whole in the conversation (`KEPT_WHOLE_TOOLS` in prune.ts)
// until a summary replaces it, so every summary of the conversation forgets them.
const MAX_PAGES = 100
// A page past this size is never compared: holding it costs more than a diff saves.
const LARGEST_KEPT_PAGE = 200_000
const pages = new Map<string, string>()

const keyOf = (agentId: string, sessionId: string, url: string) => `${agentId}\n${sessionId}\n${url}`

// Past this share of the page changed, the page goes whole; a short page goes whole anyway, it costs
// less than the note.
const LARGEST_CHANGE = 0.5
const SMALLEST_DIFFED_PAGE = 2_000
const DIFF_CHARS = 15_000

function linesOutOf(lines: string[], other: string[]): string[] {
    const left = new Map<string, number>()
    for (const line of other) left.set(line, (left.get(line) ?? 0) + 1)
    return lines.filter(line => {
        const count = left.get(line) ?? 0
        if (count === 0) return true
        left.set(line, count - 1)
        return false
    })
}

/** The lines that changed since the browser last read this page in the conversation, or null to send it whole. */
export function changesSinceLastRead(agentId: string, sessionId: string, url: string, text: string): string | null {
    const key = keyOf(agentId, sessionId, url)
    const before = pages.get(key)
    pages.delete(key)
    if (text.length <= LARGEST_KEPT_PAGE) pages.set(key, text)
    if (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value!)
    if (before === undefined || text.length < SMALLEST_DIFFED_PAGE) return null
    const now = text.split('\n').filter(line => line.trim())
    const then = before.split('\n').filter(line => line.trim())
    const added = linesOutOf(now, then)
    const gone = linesOutOf(then, now)
    if (added.length + gone.length > Math.max(now.length, then.length) * LARGEST_CHANGE) return null
    const changes = [...gone.map(line => `- ${line}`), ...added.map(line => `+ ${line}`)].join('\n')
    if (changes.length > DIFF_CHARS) return null
    const what = added.length + gone.length === 0 ? 'nothing changed' : `${gone.length} line${gone.length === 1 ? '' : 's'} gone (-) and ${added.length} new (+)`
    return `[Read again: ${what} since your earlier read of this page in this conversation, which is still above; the rest of the page is as it was then.]${changes ? `\n${changes}` : ''}`
}

export function forgetPageReads(agentId: string, sessionId: string): void {
    const prefix = `${agentId}\n${sessionId}\n`
    for (const key of [...pages.keys()]) if (key.startsWith(prefix)) pages.delete(key)
}
