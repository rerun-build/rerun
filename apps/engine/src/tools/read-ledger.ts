import { createHash } from 'node:crypto'
import type { ToolSet } from 'ai'
import { toolResultText } from './builtin/tool-result-file.js'

// The tools that read a file, a skill or a page of the Brain. Within a run, every result stays in the
// conversation until a summary replaces it: the same content read again would only be paid twice.
const LEDGER_TOOLS = new Set(['fs_read', 'shared_read', 'agent_files_read', 'skill_read', 'skill_read_file', 'brain_read'])

// Shorter, a result costs less than the note that stands for it.
const SMALLEST_NOTED_RESULT = 500

export const UNCHANGED_NOTE = '[Unchanged since you read it earlier in this run: that result is still above. Read it there rather than again.]'

/**
 * What a run has read, by tool and arguments, as the fingerprint of the content it got. A second read
 * that finds the same content gets `UNCHANGED_NOTE`; a content changed since, by the coworker or behind
 * its back, comes back whole. `ledger` is the run's: a summary of the run clears it.
 */
export function withReadLedger(tools: ToolSet, ledger: Map<string, string>): ToolSet {
    const noted: ToolSet = { ...tools }
    for (const name of LEDGER_TOOLS) {
        const t = tools[name]
        const execute = t?.execute
        if (!t || !execute) continue
        noted[name] = {
            ...t,
            execute: async (input: unknown, options: Parameters<typeof execute>[1]) => {
                const result: unknown = await execute(input as never, options)
                if (typeof result !== 'string' || result.length < SMALLEST_NOTED_RESULT) return result
                const key = `${name} ${JSON.stringify(input)}`
                const fingerprint = createHash('sha256').update(toolResultText(result)).digest('hex')
                if (ledger.get(key) === fingerprint) return UNCHANGED_NOTE
                ledger.set(key, fingerprint)
                return result
            },
        } as typeof t
    }
    return noted
}
