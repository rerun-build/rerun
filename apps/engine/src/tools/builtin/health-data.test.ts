import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-health-tool-'))

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { rm } = await import('node:fs/promises')
const { healthDir } = await import('../../config/paths.js')
const { addHealthDays, forgetHealthData, setHealthSharing } = await import('../../health-data/store.js')
const { healthDataTools, requestHealthDataTool, unsharedHealthTool } = await import('./health-data.js')
type RunContext = import('../../runtime/context.js').RunContext

const NOW = new Date('2026-12-29T10:00:00Z')

const ctxWith = (agent: { id: string; hubAgentId?: string } = { id: 'maya' }, authorId = 'u-ana') => ({ agent, author: { id: authorId } }) as unknown as RunContext
const call = async (input: Record<string, unknown>, ctx = ctxWith()) => (await runTool((await healthDataTools(ctx)).read_health, { days: 7, ...input }, { toolCallId: 'c', messages: [] })) as { people: { person: string }[]; warning?: string; error?: string }

async function share(personId: string, personName: string, steps = 8432) {
    await setHealthSharing(personId, { source: 'apple-health', deviceId: `phone-${personId}`, kinds: ['steps', 'sleep'], access: { everyone: false, agentIds: ['maya'] }, personName })
    await addHealthDays(personId, {
        deviceId: `phone-${personId}`,
        timezone: 'Europe/Paris',
        days: [
            { date: '2026-12-28', steps, sleep: null, heart: null, workouts: [] },
            { date: '2026-12-29', steps: 0, sleep: { minutes: 432, start: '2026-12-28T23:40', end: '2026-12-29T07:10' }, heart: null, workouts: [] },
        ],
    })
}

beforeEach(async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    await rm(healthDir(), { recursive: true, force: true })
})
afterEach(() => vi.useRealTimers())

describe('read_health', () => {
    it('is not there for a coworker nobody shares with', async () => {
        expect(await healthDataTools(ctxWith())).toEqual({})
        await share('u-ana', 'Ana')
        expect(await healthDataTools(ctxWith({ id: 'leo' }))).toEqual({})
        expect(Object.keys(await healthDataTools(ctxWith()))).toEqual(['read_health'])
    })

    it('follows the coworker a delegate works for', async () => {
        await share('u-ana', 'Ana')
        expect(Object.keys(await healthDataTools(ctxWith({ id: 'task-1', hubAgentId: 'maya' })))).toEqual(['read_health'])
    })

    it('gives the figures of each day, and names the days without a measure rather than a zero', async () => {
        await share('u-ana', 'Ana')
        const { people } = await call({ days: 3 })
        expect(people).toEqual([
            {
                person: 'Ana',
                is_writing_to_you: true,
                source: 'Apple Health',
                today: 'Tuesday 2026-12-29',
                timezone: 'Europe/Paris',
                last_sync: '2026-12-29 11:00',
                shares: ['steps', 'sleep'],
                days: [
                    { date: 'Tuesday 2026-12-29', steps: 0, sleep: { asleep: '7h12', from: '2026-12-28 23:40', to: '2026-12-29 07:10' } },
                    { date: 'Monday 2026-12-28', steps: 8432 },
                ],
                no_data: { steps: ['2026-12-27'], sleep: ['2026-12-28', '2026-12-27'] },
            },
        ])
    })

    it('tells two people apart, and refuses a name nobody has', async () => {
        await share('u-ana', 'Ana')
        await share('u-bo', 'Bo', 100)
        expect((await call({})).people.map(p => p.person)).toEqual(['Ana', 'Bo'])
        const { people } = await call({ person: 'bo' })
        expect(people).toHaveLength(1)
        expect(people[0]).toMatchObject({ is_writing_to_you: false })
        expect((await call({ person: 'Zoe' })).error).toContain('Shared: Ana, Bo')
    })

    it('never lets a teammate\'s figures pass for those of the person writing, who shares none', async () => {
        await share('u-bo', 'Bo', 5111)
        const { warning } = await call({})
        expect(warning).toContain("Bo's, never theirs")
        expect(warning).toContain('request_health_data')
        await share('u-ana', 'Ana')
        expect(await call({})).not.toHaveProperty('warning')
        expect(await call({ person: 'bo' })).not.toHaveProperty('warning')
    })

    it('has nothing left to give once the person stopped during the run', async () => {
        await share('u-ana', 'Ana')
        const tools = await healthDataTools(ctxWith())
        await forgetHealthData('u-ana')
        expect(await runTool(tools.read_health, { days: 7 }, { toolCallId: 'c', messages: [] })).toMatchObject({ ok: false })
    })

    it('sends back to the card while nobody shares', async () => {
        const { read_health } = unsharedHealthTool()
        expect(read_health!.description).toContain('request_health_data')
        expect(await runTool(read_health, { days: 7 }, { toolCallId: 'c', messages: [] })).toMatchObject({ ok: false, error: expect.stringContaining('request_health_data') })
    })
})

describe('request_health_data', () => {
    const ask = async (healthCard: boolean, authorId = 'u-ana', kinds?: string[]) => runTool(requestHealthDataTool({ ...ctxWith({ id: 'maya' }, authorId), healthCard }).request_health_data, { reason: 'Your training plan', kinds }, { toolCallId: 'c', messages: [] })

    it('shows the card to a phone that can answer it', async () => {
        expect(JSON.stringify(await ask(true))).toContain('end your turn')
    })

    it('says where to share from when the person writes from elsewhere', async () => {
        await expect(ask(false)).rejects.toThrow('open the mobile app')
    })

    it('asks nothing of a person who shares already, and still asks a teammate who does not', async () => {
        await share('u-ana', 'Ana')
        await expect(ask(true)).rejects.toThrow('read_health')
        expect(JSON.stringify(await ask(true, 'u-bo'))).toContain('end your turn')
    })

    it('asks for a kind the person does not share yet, never for the ones they do', async () => {
        await share('u-ana', 'Ana')
        await expect(ask(true, 'u-ana', ['steps', 'sleep'])).rejects.toThrow('steps, sleep')
        expect(JSON.stringify(await ask(true, 'u-ana', ['steps', 'heart']))).toContain('end your turn')
    })
})
