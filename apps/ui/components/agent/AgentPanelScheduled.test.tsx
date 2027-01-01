// @vitest-environment happy-dom
import { act, createElement as h, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EngineSchedule } from '@/lib/engine/types'

// A routine's time is picked with the controls of its editor (RER-1655): what each change sends the engine.

const actions = vi.hoisted(() => ({ schedule: null as unknown, update: vi.fn(), parse: vi.fn() }))

vi.mock('motion/react', async original => (await import('@/test/motion-mock')).motionMock({ original: await original<object>() }))
vi.mock('@/app/api/_actions/agent-routines.actions', () => ({
    getScheduleAction: async () => ({ schedule: actions.schedule, canRename: true }),
    updateScheduleAction: actions.update,
    parseScheduleAction: actions.parse,
    createScheduleAction: vi.fn(),
    deleteScheduleAction: vi.fn(),
    testScheduleAction: vi.fn(),
    listAgentRoutinesAction: vi.fn(),
    listScheduleRunsAction: vi.fn(),
    listTaskOutcomesAction: async () => ({}),
    scriptSupportAction: async () => ({ scripts: true, longScripts: true }),
}))
vi.mock('@/components/agent/AgentRunHistory', () => ({ adoptRunSession: vi.fn(), RunHistoryList: () => null }))
const runModel = vi.hoisted(() => ({ pick: { connectionId: null, model: null }, setPick: () => {}, availableGroups: [], providerFor: () => null, agentModel: null, smartRoutingAvailable: false }))
vi.mock('@/components/agent/RunModelField', () => ({ RunModelField: () => null, useRunModel: () => runModel }))
vi.mock('@/components/agent/TaskNotifyField', () => ({ TaskNotifyField: () => null }))
vi.mock('@/components/agent/TaskOutcomeFooter', () => ({ TaskOutcomeFooter: () => null }))
vi.mock('@/components/agent/ScriptRoutine', () => ({ ModeLink: ({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) => h('button', { type: 'button', onClick, disabled }, label), newScriptDraft: () => ({ runsOn: null, folder: 'shared/', timeoutSec: 300, notify: 'failures' }), ScriptFields: () => null, ScriptGlyph: () => null, ScriptNotifyToggle: () => null, ScriptLastRunCard: () => null, ScriptOutcomeFooter: () => 'how the script ended', ScriptRunHistory: () => null }))
const shown = vi.hoisted(() => ({ tasks: null as unknown }))
vi.mock('@/hooks/useTaughtTasks', () => ({ useTaughtTasks: () => ({ data: shown.tasks, error: null, loading: false, retry: () => {}, update: () => {} }) }))
vi.mock('@/components/agent/TimezoneCombobox', () => ({ TimezoneCombobox: ({ value }: { value: string }) => h('output', { 'data-zone': value }) }))
vi.mock('@/components/routines/RoutineMenu', () => ({ RoutineMenu: () => null }))
const listed = vi.hoisted(() => ({ routines: null as unknown }))
vi.mock('@/components/routines/useRoutines', () => ({ useRoutines: () => ({ routines: listed.routines, reload: () => {} }) }))
vi.mock('@/components/computers/useMentionComputers', () => ({ useMentionComputers: () => ({ computers: [] }) }))
vi.mock('@/components/ui/markdown-textarea', () => ({ MarkdownTextarea: () => null }))
vi.mock('@/components/ui/panel-steps', () => ({ PanelSteps: ({ children }: { children: ReactNode }) => h('div', null, children) }))
vi.mock('@/hooks/useAgentSetup', () => ({ useAgentSetup: () => ({ pending: false, sessionId: null }) }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => true }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useAgentPermissionReason: () => undefined }))
const errorText = vi.hoisted(() => () => 'error')
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => errorText }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { timezone: 'Europe/Paris' } }) }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: Object.assign(() => 0, { getState: () => ({ requestSchedulesRefresh: () => {} }) }) }))
vi.mock('@rerun/ui/foreman', () => ({ RoutineList: ({ routines, renderFooter }: { routines: { slug: string }[]; renderFooter: (routine: object) => ReactNode }) => routines.map(each => h('p', { key: each.slug, id: each.slug }, renderFooter(each))) }))
vi.mock('@rerun/ui/iso-grid', () => ({ AgentBuddy: () => null }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { AgentPanelScheduled } = await import('./AgentPanelScheduled')

const DAY = 86_400_000
const inDays = (days: number) => new Date(Math.floor(Date.now() / DAY) * DAY + days * DAY + 9 * 3_600_000).toISOString()
const routine = (timing: Partial<EngineSchedule>) => ({ slug: 'digest', name: 'Digest', description: '', enabled: true, cron: null, runAt: null, timezone: 'Europe/Paris', everyWeeks: null, weeksFrom: null, lastRunAt: null, connectionId: null, provider: null, model: null, effort: null, smartRoute: null, kind: 'instruction', script: null, body: 'Write the digest.', createdAt: '2026-11-06T11:00:00.000Z', ...timing })

const flush = () => act(async () => await new Promise(resolve => setTimeout(resolve, 0)))
let root: Root
let container: HTMLDivElement

async function open(timing: Partial<EngineSchedule>, focusSlug: string | null = 'digest') {
    actions.schedule = routine(timing)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root.render(h(AgentPanelScheduled, { agentId: 'scout', agentName: 'Scout', onOpenSession: () => {}, focusSlug })))
    await flush()
}

const button = (name: string) => {
    const found = [...container.querySelectorAll('button')].find(each => each.textContent?.trim() === name || each.getAttribute('aria-label') === name)
    if (!found) throw new Error(`No button ${name} in ${container.textContent}`)
    return found
}
const press = async (name: string) => {
    await act(async () => button(name).click())
    await flush()
}
async function type(selector: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(selector)!
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    return input
}
async function describeTime(text: string) {
    const input = await type('input[aria-label="Describe the schedule"]', text)
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    await flush()
}
async function saved() {
    await press('Save changes')
    return actions.update.mock.calls.at(-1)![2]
}

beforeEach(() => {
    actions.update.mockReset().mockResolvedValue({ success: true })
    actions.parse.mockReset()
    shown.tasks = null
    listed.routines = null
})
afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('the time of a routine', () => {
    it('renames a one-off that already ran without sending its time', async () => {
        await open({ runAt: inDays(-3), lastRunAt: inDays(-3), enabled: false })
        expect(container.textContent).toContain('This time has passed')
        await type('input[placeholder="Daily digest"]', 'Old digest')
        const sent = await saved()
        expect(sent).toMatchObject({ name: 'Old digest', enabled: false })
        expect(sent).not.toHaveProperty('runAt')
        expect(sent).not.toHaveProperty('cron')
    })

    it('switches a one-off that ran back on once it is given a new time', async () => {
        await open({ runAt: inDays(-3), lastRunAt: inDays(-3), enabled: false })
        await press('Repeats')
        expect(await saved()).toMatchObject({ cron: expect.stringMatching(/^0 1[01] \* \* 1-5$/), everyWeeks: 1, enabled: true })
    })

    it('leaves off a one-off paused before its time', async () => {
        await open({ runAt: inDays(3), enabled: false })
        await press('Repeats')
        expect(await saved()).toMatchObject({ enabled: false })
    })

    it('makes a routine run once from its next run, never from a time already past', async () => {
        await open({ cron: '0 8 * * *' })
        await press('Once')
        expect(container.textContent).not.toContain('This time has passed')
        expect(Date.parse((await saved()).runAt)).toBeGreaterThan(Date.now())
    })

    it('keeps the first week of a routine every two weeks when a day is added', async () => {
        await open({ cron: '0 9 * * 1', everyWeeks: 2, weeksFrom: '2026-11-02' })
        await press('Wednesday')
        expect(await saved()).toMatchObject({ cron: '0 9 * * 1,3', everyWeeks: 2, weeksFrom: '2026-11-02' })
    })

    it('reads a sentence in the zone of the routine, and takes the one it names', async () => {
        await open({ cron: '0 8 * * *' })
        actions.parse.mockResolvedValue({ success: true, data: { mode: 'runAt', runAt: inDays(5), timezone: 'America/New_York', label: '' } })
        await describeTime('in five days, New York time')
        expect(actions.parse.mock.calls[0][1]).toMatchObject({ timezone: 'Europe/Paris' })
        expect(container.querySelector('output')?.dataset.zone).toBe('America/New_York')
        expect(await saved()).toMatchObject({ runAt: inDays(5), timezone: 'America/New_York' })
    })

    it('reads a date in the zone of the routine when the one it names does not exist', async () => {
        await open({ cron: '0 8 * * *' })
        actions.parse.mockResolvedValue({ success: true, data: { mode: 'runAt', runAt: inDays(5), timezone: 'Paris', label: '' } })
        await describeTime('in five days, Paris time')
        expect(container.querySelector('output')?.dataset.zone).toBe('Europe/Paris')
        expect(await saved()).toMatchObject({ runAt: inDays(5), timezone: 'Europe/Paris' })
    })

    it('refuses a rhythm in a zone that does not exist, and can be asked again', async () => {
        await open({ cron: '0 8 * * *' })
        actions.parse.mockResolvedValue({ success: true, data: { mode: 'cron', cron: '0 9 * * *', timezone: 'Tokyo', label: '' } })
        await describeTime('every day at 9, Tokyo time')
        expect(container.querySelector('input[aria-label="Describe the schedule"]')?.getAttribute('aria-invalid')).toBe('true')
        expect(container.querySelector<HTMLInputElement>('input[type="time"]')?.value).toBe('08:00')
        actions.parse.mockResolvedValue({ success: true, data: { mode: 'cron', cron: '0 9 * * *', timezone: 'Asia/Tokyo', label: '' } })
        await describeTime('every day at 9, Asia/Tokyo')
        expect(await saved()).toMatchObject({ cron: '0 9 * * *', timezone: 'Asia/Tokyo' })
    })

    it('says every how many weeks a rhythm the controls cannot write runs', async () => {
        await open({ cron: '0 9,12 * * 1', everyWeeks: 2, weeksFrom: '2026-11-02' })
        expect(container.textContent).toContain('Every other Monday at 9:00 AM, 12:00 PM')
    })

    it('shows no next run for a cron with no zone of its own', async () => {
        await open({ cron: '0 8 * * *', timezone: null })
        expect(container.textContent).not.toContain('Next run')
    })
})

describe('a routine that runs a shown task', () => {
    const version = { changing: ['s2'], steps: [{ id: 's1', kind: 'open', target: 'site.example', url: 'https://site.example' }, { id: 's2', kind: 'fill', target: 'Name', value: 'Alex' }, { id: 's3', kind: 'fill', target: 'Team', value: 'Sales' }] }
    const task = { slug: 'create', name: 'Create', saved: version, draft: null, createdAt: '', updatedAt: '' }
    const script = { runsOn: null, folder: 'shared/', timeoutSec: 300, notify: 'failures' } as const

    it('is offered only once the coworker has a saved task', async () => {
        shown.tasks = [{ ...task, saved: null, draft: version }]
        await open({ cron: '0 8 * * *' })
        expect(container.textContent).not.toContain('Run a task you showed instead')
    })

    it('replaces the instruction, with the value of each field that changes', async () => {
        shown.tasks = [task]
        await open({ cron: '0 8 * * *' })
        await press('Run a task you showed instead')
        expect(container.querySelector('input[value="Sales"]')).toBeNull()
        await type('input[value="Alex"]', 'Sam')
        expect(await saved()).toMatchObject({ kind: 'script', body: '', model: null, script: { ...script, task: { slug: 'create', values: { Name: 'Sam' } } } })
    })

    it('opens on the values it has, and goes back to an instruction', async () => {
        shown.tasks = [task]
        await open({ cron: '0 8 * * *', kind: 'script', body: 'exit 1', script: { ...script, task: { slug: 'create', values: { Name: 'Kim' } } } })
        expect(container.querySelector('input[value="Kim"]')).not.toBeNull()
        await press('Write an instruction instead')
        expect(button('Save changes').hasAttribute('disabled')).toBe(true)
    })

    it('does not keep the limit of a script that may run for days', async () => {
        shown.tasks = [task]
        await open({ cron: '0 8 * * *', kind: 'script', body: 'exit 1', script: { ...script, timeoutSec: 0, task: { slug: 'create', values: { Name: 'Kim' } } } })
        await type('input[value="Kim"]', 'Sam')
        expect(await saved()).toMatchObject({ script: { timeoutSec: 3600, task: { slug: 'create', values: { Name: 'Sam' } } } })
    })

    it('says so when its task was deleted, and is not saved as it is', async () => {
        shown.tasks = []
        await open({ cron: '0 8 * * *', kind: 'script', body: 'exit 1', script: { ...script, task: { slug: 'create', values: {} } } })
        expect(container.textContent).toContain('This task no longer exists.')
        expect(button('Save changes').hasAttribute('disabled')).toBe(true)
    })
})

describe('the list of routines', () => {
    it('never says that a script running since its first start never ran', async () => {
        const script = { kind: 'script', agentId: 'scout', runningSince: null, lastRunAt: null }
        listed.routines = [
            { ...script, slug: 'bot', runningSince: '2026-12-31T08:00:00.000Z' },
            { ...script, slug: 'export' },
        ]
        await open({}, null)
        expect(container.querySelector('#bot')?.textContent).toBe('')
        expect(container.querySelector('#export')?.textContent).toBe('how the script ended')
    })
})
