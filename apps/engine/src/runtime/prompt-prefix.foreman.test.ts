import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-prompt-prefix-foreman-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { calls } = vi.hoisted(() => ({ calls: [] as Array<{ prompt: unknown; tools?: unknown[] }> }))

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))

vi.mock('../agents/providers.js', async importOriginal => (await import('./__fixtures__/text-model.js')).providersWithTextModel(await importOriginal<object>(), options => void calls.push({ prompt: options.prompt, tools: options.tools }), () => `answer ${calls.length}`))

const { beforeAll, describe, expect, it } = await import('vitest')
const { FOREMAN_AGENT_ID, foremanBriefSchema } = await import('@rerun/contracts')
const { ensureForeman } = await import('../agents/foreman.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { migrate } = await import('../db/migrate.js')
const { writeMemory } = await import('../memory/store.js')
const { runAgent } = await import('./loop.js')

const brief = foremanBriefSchema.parse(JSON.parse(readFileSync(resolve(import.meta.dirname, '__fixtures__/foreman-brief.web-vault.json'), 'utf8')))

function withoutCacheMarkers(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutCacheMarkers)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'providerOptions').map(([key, inner]) => [key, withoutCacheMarkers(inner)]))
}

// The hub sends the brief again with every message: as long as the person stays on one surface, the
// Chief of Staff's prompt and tool list must come out the same, or every turn writes the cache again.
describe('the prefix a provider caches, for the Chief of Staff', () => {
    beforeAll(async () => {
        await migrate()
        await ensureForeman()
    })

    it('opens the next turn with every byte and every tool of the previous request, even after a memory is written', async () => {
        const chiefOfStaff = async () => ({ ...(await getAgent(FOREMAN_AGENT_ID)), brief })
        const session = await createSession(FOREMAN_AGENT_ID, 'first')
        const first = await runAgent(await chiefOfStaff(), session.id, 'Hello, what can you do?')
        await first.settled
        await writeMemory(await getAgent(FOREMAN_AGENT_ID), 'The company sells bread to hotels.')
        const second = await runAgent(await chiefOfStaff(), session.id, 'Tell me more.')
        await second.settled

        const [before, after] = calls.map(call => withoutCacheMarkers(call.prompt) as unknown[])
        expect(after.slice(0, before.length)).toEqual(before)
        expect(calls[1]!.tools).toEqual(calls[0]!.tools)
        expect(calls[0]!.tools?.length).toBeGreaterThan(50)
    })
})
