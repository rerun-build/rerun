import { listMemoryFiles } from './files.js'
import { computeStrength, memoryStatus } from './decay.js'
import { listMemories } from '../db/repos/memories.js'

function headline(content: string): string {
    const line =
        content
            .split('\n')
            .map(l => l.trim())
            .find(l => l.length > 0) ?? ''
    return line.length > 120 ? `${line.slice(0, 117)}...` : line
}

// About 11,000 tokens on Claude. The index rides in every conversation, whole after each summary: at 1,406
// memories (189,000 characters) it filled the compaction threshold on its own, and every turn summarised the
// one before (RER-1390). Past this, the newest lines are listed and `memory_recall` searches the rest.
export const MEMORY_INDEX_MAX_CHARS = 30_000

// The newest lines that fit, still oldest first: a write adds one line and drops the oldest listed one.
function newestWithin(lines: string[], budget: number): string[] {
    let used = 0
    let start = lines.length
    while (start > 0 && used + lines[start - 1].length + 1 <= budget) {
        start--
        used += lines[start].length + 1
    }
    return lines.slice(start)
}

const memoriesAre = (count: number, kind: string) => `${count} ${kind} ${count === 1 ? 'memory is' : 'memories are'}`

export async function buildMemoryIndex(agentId: string): Promise<string> {
    const [files, rows] = await Promise.all([listMemoryFiles(agentId), listMemories(agentId).catch(() => [])])
    if (files.length === 0) return ''
    const statsById = new Map(rows.map(r => [r.id, r]))
    const active = files.filter(f => {
        const stats = statsById.get(f.id)
        if (!stats) return true
        return memoryStatus(computeStrength(stats)) === 'active'
    })
    const dormantCount = files.length - active.length
    // Oldest first, by creation: a write appends a line instead of reordering the whole index, which
    // the conversation carries again whole each time it changes.
    const all = active
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .map(f => `- (${f.kind}) ${headline(f.content)}`)
    const lines = newestWithin(all, MEMORY_INDEX_MAX_CHARS)
    const olderCount = all.length - lines.length
    const olderNote = olderCount > 0 ? `\n\n${memoriesAre(olderCount, 'older')} not listed; memory_recall searches them.` : ''
    const dormantNote = dormantCount > 0 ? `\n\n${memoriesAre(dormantCount, 'dormant')} not listed; pass includeDormant to memory_recall to search them.` : ''
    if (all.length === 0 && dormantCount === 0) return ''
    const scope = olderCount > 0 ? 'your most recent memories' : 'everything you have remembered'
    return `This is an index of ${scope}. It tells you what you know, not the full detail. When a request touches anything listed here, call memory_recall to fetch the full content before answering.\n\n${lines.join('\n')}${olderNote}${dormantNote}`
}
