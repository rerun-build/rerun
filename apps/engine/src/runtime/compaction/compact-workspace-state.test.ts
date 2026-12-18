import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-compact-state-'))
process.env.RERUN_API_KEY = ''

// Counted at Claude's own ratio of characters to tokens: the loop only shows at the real one.
const state = await vi.hoisted(async () => (await import('./__fixtures__/compact-setup.js')).createCompactState())
const memories = vi.hoisted(() => ({ files: [] as Array<{ id: string; kind: string; tags: string[]; createdAt: string; content: string; path: string }> }))
vi.mock('../../agents/providers.js', async () => (await import('./__fixtures__/compact-setup.js')).providersMock(state))
vi.mock('../../connections/cli-auth.js', async () => (await import('./__fixtures__/compact-setup.js')).cliAuthMock(state))
vi.mock('../../db/repos/messages.js', async () => (await import('./__fixtures__/compact-setup.js')).messagesMock(state))
vi.mock('../../db/repos/telemetry.js', async () => (await import('./__fixtures__/compact-setup.js')).telemetryMock(state))
vi.mock('../../db/repos/runs.js', async () => (await import('./__fixtures__/compact-setup.js')).runsMock(state))
vi.mock('../../db/repos/checkpoints.js', async () => (await import('./__fixtures__/compact-setup.js')).checkpointsMock(state))
vi.mock('../../memory/files.js', () => ({ listMemoryFiles: async () => memories.files }))
vi.mock('../../db/repos/memories.js', () => ({ listMemories: async () => [] }))

const { afterEach, describe, expect, it } = await import('vitest')
const { prepareRunHistory } = await import('./compact.js')
const { buildMemoryIndex } = await import('../../memory/index.js')
const { wholeWorkspaceState, workspaceStateUpdate } = await import('../../agents/workspace-state.js')
const { context, resetCompactState, row } = await import('./__fixtures__/compact-setup.js')

afterEach(() => resetCompactState(state))

const MODEL = 'claude-sonnet-4-6'
// The other sections of the coworker's state (skills, brain, databases, services…), 21,600 characters, and a stable prompt.
const OTHER_SECTIONS = `<database>\n${'d'.repeat(21_600)}\n</database>`
const STABLE_PROMPT = 's'.repeat(40_000)
const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString()
const MEMORIES = Array.from({ length: 1406 }, (_, i) => ({ id: `m${i}`, kind: 'fact', tags: [], createdAt: at(i), content: `memory ${i} ${'w'.repeat(110)}`, path: `/m/${i}.md` }))
// What the index was before it had a budget: one line per memory, 189,084 characters for 1,406 memories.
const UNBOUNDED_INDEX = MEMORIES.map(m => `- (fact) ${m.content.slice(0, 117)}...`).join('\n')

function claudeCtx() {
    return context(MODEL, { provider: 'claude', agent: { id: 'a', resolved: { provider: 'claude', model: MODEL, connection: null } } }).ctx
}

// Turn 1 of a conversation, stored with the whole state as the engine stores it, then turn 2 prepared.
async function secondTurn(memoryIndex: string) {
    const volatile = `<memory_index>\n${memoryIndex}\n</memory_index>\n\n${OTHER_SECTIONS}`
    state.rows = [
        row(0, 'user', [{ type: 'text', text: wholeWorkspaceState(volatile), providerOptions: { rerun: { context: true } } }, { type: 'text', text: 'Why only 8 sign-ups today?' }]),
        row(1, 'assistant', [{ type: 'text', text: 'a'.repeat(20_000) }]),
    ]
    const history = await prepareRunHistory(claudeCtx(), `${STABLE_PROMPT}\n\n${volatile}`)
    return { history, stateSent: workspaceStateUpdate(volatile, history) }
}

// RER-1390: a coworker with 1,406 memories had a turn 2 summarise turn 1, the summary dropped the state, and
// the turn sent it whole again: every turn of the conversation was compacted.
describe('a coworker with many memories on a 200K Claude CLI window', () => {
    it('summarised turn 1 and sent the whole state again when the index had no budget', async () => {
        const { stateSent } = await secondTurn(UNBOUNDED_INDEX)

        expect(state.saved).toHaveLength(1)
        expect(stateSent.startsWith('<workspace_state>\nThe current state of your workspace.')).toBe(true)
        expect(stateSent.length).toBeGreaterThan(200_000)
    })

    it('keeps turn 1 and sends no state again once the index stays within its budget', async () => {
        memories.files = MEMORIES

        const { history, stateSent } = await secondTurn(await buildMemoryIndex('a'))

        expect(state.saved).toHaveLength(0)
        expect(state.prompts).toHaveLength(0)
        expect(history).toHaveLength(2)
        expect(stateSent).toBe('')
    })
})
