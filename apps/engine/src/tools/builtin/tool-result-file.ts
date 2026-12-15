import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { bestEffort } from '@rerun/contracts'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { newId } from '../../lib/ids.js'
import type { UntrustedGuard } from '../../security/guard.js'
import { resolveInWorkspace } from '../sandbox.js'
import { fileSafe, pruneSavedFiles, READ_BUDGET } from './saved-files.js'
import { COMPACTION_PRUNE_OUTPUT_CHAR_THRESHOLD } from '../../runtime/compaction/config.js'

// A tool result lands in the conversation and is sent again on every later step of the run, so no
// tool, whatever answers it (a native tool, the hub, an MCP server), hands the model more than this.
// What lies beyond is kept whole in the coworker's workspace, out of any capture or share of it, and
// read back a page at a time.
export const TOOL_RESULT_CHAR_LIMIT = 40_000
export const TOOL_RESULTS_DIR = '.rerun/tool-results'
export const TOOL_RESULT_READ_TOOL = 'tool_result_read'

// paid_data keeps its own answers whole and shows their outline, under this limit already.
const SELF_CAPPED_TOOLS = new Set(['paid_data', TOOL_RESULT_READ_TOOL])

export const toolResultText = (result: unknown): string => (typeof result === 'string' ? result : (JSON.stringify(result) ?? ''))

// Best effort: a full disk or an unwritable workspace leaves the result cut, only unsaved.
export async function saveToolResult(agentId: string, toolName: string, text: string): Promise<string | null> {
    try {
        const dir = await resolveInWorkspace(agentId, TOOL_RESULTS_DIR)
        await mkdir(dir, { recursive: true })
        const name = `${fileSafe(toolName)}-${new Date().toISOString().slice(0, 10)}-${newId()}.txt`
        await writeFile(join(dir, name), text)
        await pruneSavedFiles(dir, name, '.txt')
        return `${TOOL_RESULTS_DIR}/${name}`
    } catch {
        return null
    }
}

const SAVED_RESULT_NAME = /^(.+)-\d{4}-\d{2}-\d{2}-[^-]+\.txt$/
const CALL_COPY_NAME = /^(.+)--[\w.]+\.txt$/

// The tool a saved result came from, read off the name saveToolResult or keepCallCopy gave its file.
export function savedResultToolName(fileName: string): string | null {
    return fileName.match(CALL_COPY_NAME)?.[1] ?? fileName.match(SAVED_RESULT_NAME)?.[1] ?? null
}

/**
 * Where a result the history would later prune is kept whole, under the id of its call: a later turn
 * sends a short stub of it with this path rather than the result itself (`withSavedResultsAsPointers`),
 * and what the tool answered stays as it was. A result cut at the limit has its copy already.
 */
// Named after the call and what it answered: some providers number their calls again in every answer, and
// the same id may come back for another result.
export const callCopyPath = (toolName: string, toolCallId: string, text: string): string =>
    `${TOOL_RESULTS_DIR}/${fileSafe(toolName)}--${createHash('sha256').update(`${toolCallId}\n${text}`).digest('hex').slice(0, 24)}.txt`

// The folder is pruned once in this many copies: listing it on every call would cost each of them.
const PRUNE_EVERY = 50
let copiesSincePrune = 0

// Best effort, after the call has answered: without its copy, the result simply stays whole in the history.
function keepCallCopy(agentId: string, toolName: string, toolCallId: string, text: string): void {
    const keeping = (async () => {
        const path = callCopyPath(toolName, toolCallId, text)
        const dir = await resolveInWorkspace(agentId, TOOL_RESULTS_DIR)
        await mkdir(dir, { recursive: true })
        await writeFile(await resolveInWorkspace(agentId, path), text)
        if (++copiesSincePrune >= PRUNE_EVERY) {
            copiesSincePrune = 0
            await pruneSavedFiles(dir, basename(path), '.txt')
        }
    })()
    bestEffort(keeping, 'keeping a copy of a tool result failed', { agent: agentId, tool: toolName })
}

// A page read on the web is saved whole already: its result points at that copy.
const hasPageCopy = (text: string) => text.includes('Saved whole: .rerun/pages/')

// `guard` turns the part the model reads into what it may read (text written outside the workspace
// goes in an untrusted block); the note on what was cut comes after it, in the engine's own words.
export async function capToolResult(agentId: string, toolName: string, text: string, guard?: (text: string) => Promise<string>): Promise<string> {
    const cut = text.length > TOOL_RESULT_CHAR_LIMIT
    const head = cut ? text.slice(0, TOOL_RESULT_CHAR_LIMIT) : text
    const shown = guard ? await guard(head) : head
    if (!cut) return shown
    const saved = await saveToolResult(agentId, toolName, text)
    const note = saved
        ? `[Cut at ${TOOL_RESULT_CHAR_LIMIT} of ${text.length} characters. The whole result of ${toolName} is saved at ${saved}: read on with ${TOOL_RESULT_READ_TOOL} from offset ${TOOL_RESULT_CHAR_LIMIT}, or grep / jq it through shell_exec. Do not call ${toolName} again for it.]`
        : `[Cut at ${TOOL_RESULT_CHAR_LIMIT} of ${text.length} characters, and the rest could not be saved: ask ${toolName} for less (fewer items, a narrower query) rather than retrying as is.]`
    return `${shown}\n…\n${note}`
}

// Every tool of the set, wrapped: a result under the limit comes back untouched, objects included,
// a bigger one as its first characters and where the rest is. A text a tool brought from outside the
// workspace always goes through `untrusted`.
export function capToolSet(tools: ToolSet, agentId: string, untrusted?: UntrustedGuard): ToolSet {
    const capped: ToolSet = {}
    for (const [name, t] of Object.entries(tools)) {
        const execute = t.execute
        if (!execute || SELF_CAPPED_TOOLS.has(name)) {
            capped[name] = t
            continue
        }
        capped[name] = {
            ...t,
            execute: async (input: unknown, options: Parameters<typeof execute>[1]) => {
                const result: unknown = await execute(input as never, options)
                const source = untrusted && typeof result === 'string' ? untrusted.sourceOf(name, input) : null
                const text = toolResultText(result)
                // The copy holds what the model received, a text from outside already in its untrusted block.
                const shown = source && untrusted ? await capToolResult(agentId, name, result as string, guarded => untrusted.guard(source, guarded)) : text.length <= TOOL_RESULT_CHAR_LIMIT ? result : await capToolResult(agentId, name, text)
                const shownText = toolResultText(shown)
                if (shownText.length > COMPACTION_PRUNE_OUTPUT_CHAR_THRESHOLD && text.length <= TOOL_RESULT_CHAR_LIMIT && options?.toolCallId && !hasPageCopy(shownText)) keepCallCopy(agentId, name, options.toolCallId, shownText)
                return shown
            },
        } as typeof t
    }
    return capped
}

export type ToolResultRead = { saved: string; total: number; offset: number; text: string; next?: number }

export async function readToolResult(agentId: string, saved: string, offset = 0, limit = READ_BUDGET): Promise<ToolResultRead> {
    const name = saved.slice(TOOL_RESULTS_DIR.length + 1)
    if (!saved.startsWith(`${TOOL_RESULTS_DIR}/`) || name !== basename(name) || name.startsWith('.')) throw new Error(`Not a saved tool result: ${saved}. Pass the path a cut result gave.`)
    let text: string
    try {
        text = await readFile(await resolveInWorkspace(agentId, saved), 'utf8')
    } catch {
        throw new Error(`No saved tool result at ${saved}: it may be older than 30 days.`)
    }
    const end = Math.min(text.length, offset + Math.min(limit, READ_BUDGET))
    return { saved, total: text.length, offset, text: text.slice(offset, end), ...(end < text.length ? { next: end } : {}) }
}

// The page goes out as text: inside an object its quotes and line breaks would be escaped again, past
// the limit. The note comes last, where compaction looks for the path, after anything the page quotes.
function pageText({ saved, total, offset, text, next }: ToolResultRead, shown: string): string {
    const following = next === undefined ? 'this is the end' : `read on with ${TOOL_RESULT_READ_TOOL} from offset ${next}`
    return `${shown}\n[Characters ${offset} to ${offset + text.length} of ${total} of the result saved at ${saved}: ${following}.]`
}

export function toolResultReadTool(agentId: string, untrusted?: UntrustedGuard): ToolSet {
    return {
        [TOOL_RESULT_READ_TOOL]: tool({
            description: `Read more of a tool result cut at ${TOOL_RESULT_CHAR_LIMIT} characters, from an offset.`,
            inputSchema: z.object({
                saved: z.string().min(1).describe('Path the cut result gave.'),
                offset: z.number().int().min(0).optional(),
                limit: z.number().int().min(1).optional().describe(`At most ${READ_BUDGET}.`),
            }),
            execute: async ({ saved, offset, limit }) => {
                const read = await readToolResult(agentId, saved, offset, limit)
                const savedBy = savedResultToolName(read.saved.slice(TOOL_RESULTS_DIR.length + 1))
                const source = untrusted && savedBy ? untrusted.sourceOf(savedBy) : null
                return pageText(read, source && untrusted ? await untrusted.guard(source, read.text) : read.text)
            },
        }),
    }
}
