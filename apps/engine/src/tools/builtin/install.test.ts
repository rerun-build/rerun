import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-install-tool-'))
process.env.RERUN_API_KEY = ''

const state = vi.hoisted(() => ({
    order: [] as string[],
    activated: { schedules: [] as string[], triggers: [] as string[] },
    setup: {} as { keepSchedulesOff?: boolean; keepTriggersOff?: boolean },
}))

vi.mock('../../agents/setup.js', () => ({
    markSetupComplete: async (id: string) => {
        state.order.push(`complete:${id}`)
        return '2026-09-30T00:00:00.000Z'
    },
}))
vi.mock('../../agents/registry.js', () => ({
    getAgent: async (id: string) => {
        state.order.push(`load:${id}`)
        return { id, config: { setup: state.setup } }
    },
}))
vi.mock('../../agents/automations.js', () => ({
    activateAutomations: async (agent: { id: string }) => {
        state.order.push(`activate:${agent.id}`)
        return state.activated
    },
}))

const { beforeEach, describe, expect, it } = await import('vitest')
const { installTools } = await import('./install.js')

const tools = installTools({ agent: { id: 'installing', config: { setup: {} } } } as never)

async function complete(summary?: string) {
    return (await runTool(tools.install_complete, { summary }, { toolCallId: 'c', messages: [] })) as { status: string; summary: string; activated: unknown; instruction: string }
}

beforeEach(() => {
    state.order.length = 0
    state.activated = { schedules: [], triggers: [] }
    state.setup = {}
})

describe('install_complete', () => {
    it('marks the setup complete before switching on the automations of the reloaded agent', async () => {
        const out = await complete('Gmail is connected.')
        expect(state.order).toEqual(['complete:installing', 'load:installing', 'activate:installing'])
        expect(out).toEqual({
            status: 'complete',
            summary: 'Gmail is connected.',
            activated: { schedules: [], triggers: [] },
            instruction: 'Setup is recorded as complete. Tell the user in one short message what they can now ask you for.',
        })
    })

    it('defaults the summary to an empty string', async () => {
        expect((await complete()).summary).toBe('')
    })

    it.each([
        [['daily'], [], '1 scheduled task switched on'],
        [['daily', 'weekly'], [], '2 scheduled tasks switched on'],
        [[], ['stripe'], '1 webhook switched on'],
        [[], ['a', 'b', 'c'], '3 webhooks switched on'],
        [['daily'], ['a', 'b'], '1 scheduled task and 2 webhooks switched on'],
    ])('names %j schedules and %j webhooks', async (schedules, triggers, phrase) => {
        state.activated = { schedules, triggers }
        const { instruction } = await complete()
        expect(instruction).toBe(`Setup is recorded as complete and ${phrase}. Tell the user in one short message what they can now ask you for, and say when the automations will next run.`)
    })

    it('tells the coworker not to promise what its installer kept off', async () => {
        state.setup = { keepSchedulesOff: true }
        state.activated = { schedules: [], triggers: ['stripe'] }
        const { instruction } = await complete()
        expect(instruction).toBe(
            'Setup is recorded as complete and 1 webhook switched on. Tell the user in one short message what they can now ask you for, and say when the automations will next run. Your scheduled tasks stay off, as whoever installed you asked: do not say they run or when they will, only that they can be switched on from your panel when they are ready.',
        )
    })

    it('says nothing switched on when both kinds stay off', async () => {
        state.setup = { keepSchedulesOff: true, keepTriggersOff: true }
        const { instruction } = await complete()
        expect(instruction).toBe(
            'Setup is recorded as complete. Tell the user in one short message what they can now ask you for. Your scheduled tasks and webhooks stay off, as whoever installed you asked: do not say they run or when they will, only that they can be switched on from your panel when they are ready.',
        )
    })

    it('promises to switch on only the kind that is not kept off', () => {
        const kept = (setup: object) => installTools({ agent: { id: 'x', config: { setup } } } as never).install_complete.description
        expect(kept({})).toContain('switches on every scheduled task and webhook you carry.')
        expect(kept({ keepSchedulesOff: true })).toContain('switches on every webhook you carry.')
        expect(kept({ keepSchedulesOff: true, keepTriggersOff: true })).not.toContain('switches on')
    })
})
