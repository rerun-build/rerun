// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Schedule, Trigger } from '@rerun/contracts'

const board = vi.hoisted(() => ({ agents: [{ id: 'agent-1' }], openAgentTrigger: vi.fn(), openAgentSchedule: vi.fn() }))
const actions = vi.hoisted(() => ({ readTriggerAction: vi.fn(), readScheduleAction: vi.fn() }))

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@/app/api/_actions/run-origin.actions', () => actions)
vi.mock('@/components/agent/agent-tabs', () => ({ useAgentTabAllowed: () => () => true }))
vi.mock('@/lib/triggers/use-trigger-url', () => ({ useTriggerUrl: (agentId: string, slug: string) => `https://app.rerun.build/api/t/${agentId}/${slug}` }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: Object.assign((select: (state: typeof board) => unknown) => select(board), { getState: () => board }) }))

const { RunOriginLink } = await import('./RunOriginLink')

const trigger = (extra: Partial<Trigger> = {}) =>
    ({ slug: 'stripe', name: 'stripe-payment-failed', enabled: true, token: 'tok', lastFiredAt: new Date(Date.now() - 4 * 60_000).toISOString(), fireCount: 37, body: 'Draft a friendly email.', ...extra }) as Trigger
const schedule = (extra: Partial<Schedule> = {}) => ({ slug: 'digest', name: 'Daily digest', enabled: false, cron: '0 8 * * *', runAt: null, timezone: 'UTC', lastRunAt: null, body: 'Sum up the inbox.', ...extra }) as Schedule

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    vi.clearAllMocks()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    document.body.innerHTML = ''
})

const text = () => document.body.textContent?.replace(/\s+/g, ' ') ?? ''
const button = (label: string) => [...document.body.querySelectorAll('button')].find(element => element.textContent?.trim() === label)

async function openOn(props: Parameters<typeof RunOriginLink>[0]) {
    act(() => root.render(createElement(RunOriginLink, props)))
    await act(async () => button(props.name)?.click())
}

describe('the name on a run divider', () => {
    it('stays plain text without a coworker, or for one off the board', () => {
        act(() => root.render(createElement(RunOriginLink, { agentId: undefined, kind: 'webhook', slug: 'stripe', name: 'stripe' })))
        expect(container.querySelector('button')).toBeNull()
        act(() => root.render(createElement(RunOriginLink, { agentId: 'demo-agent', kind: 'routine', slug: 'digest', name: 'Daily digest' })))
        expect(container.querySelector('button')).toBeNull()
        expect(actions.readScheduleAction).not.toHaveBeenCalled()
    })

    it('opens the webhook as it is now and leads to its settings', async () => {
        actions.readTriggerAction.mockResolvedValue({ status: 'found', item: trigger() })
        await openOn({ agentId: 'agent-1', kind: 'webhook', slug: 'stripe', name: 'stripe' })
        expect(actions.readTriggerAction).toHaveBeenCalledWith('agent-1', 'stripe')
        expect(text()).toContain('stripe-payment-failed')
        expect(text()).toContain('Active')
        expect(text()).toContain('https://app.rerun.build/api/t/agent-1/stripe')
        expect(text()).toContain('37 calls, last 4 minutes ago')
        expect(text()).toContain('Draft a friendly email.')

        await act(async () => button('Open in Triggers')?.click())
        expect(board.openAgentTrigger).toHaveBeenCalledWith('agent-1', 'stripe')
    })

    it('says when the webhook is gone', async () => {
        actions.readTriggerAction.mockResolvedValue({ status: 'deleted' })
        await openOn({ agentId: 'agent-1', kind: 'webhook', slug: 'stripe', name: 'stripe' })
        expect(text()).toContain('This webhook no longer exists')
        expect(document.querySelector('[data-radix-popper-content-wrapper]')?.textContent).toContain('stripe')
        expect(button('Open in Triggers')).toBeUndefined()
    })

    it('hides the URL of a webhook that has no secret yet', async () => {
        actions.readTriggerAction.mockResolvedValue({ status: 'found', item: trigger({ token: '', lastFiredAt: null }) })
        await openOn({ agentId: 'agent-1', kind: 'webhook', slug: 'stripe', name: 'stripe' })
        expect(text()).not.toContain('https://')
        expect(text()).toContain('Never called')
    })

    it('opens a paused routine and leads to the Scheduled tab', async () => {
        actions.readScheduleAction.mockResolvedValue({ status: 'found', item: schedule() })
        await openOn({ agentId: 'agent-1', kind: 'routine', slug: 'digest', name: 'Daily digest' })
        expect(actions.readScheduleAction).toHaveBeenCalledWith('agent-1', 'digest')
        expect(text()).toContain('Paused')
        expect(text()).toContain('Never run')
        expect(text()).toContain('Sum up the inbox.')

        await act(async () => button('Open in Scheduled')?.click())
        expect(board.openAgentSchedule).toHaveBeenCalledWith('agent-1', 'digest')
    })

    it('says when the routine is gone', async () => {
        actions.readScheduleAction.mockResolvedValue({ status: 'deleted' })
        await openOn({ agentId: 'agent-1', kind: 'routine', slug: 'digest', name: 'Daily digest' })
        expect(text()).toContain('This routine no longer exists')
    })

    it('says it could not load when the machine does not answer, never that the webhook is gone', async () => {
        actions.readTriggerAction.mockResolvedValueOnce({ status: 'unavailable' }).mockResolvedValueOnce({ status: 'found', item: trigger() })
        await openOn({ agentId: 'agent-1', kind: 'webhook', slug: 'stripe', name: 'stripe' })
        expect(text()).toContain('Could not load this')
        expect(text()).not.toContain('no longer exists')

        await act(async () => button('Try again')?.click())
        expect(actions.readTriggerAction).toHaveBeenCalledTimes(2)
        expect(text()).toContain('Draft a friendly email.')
        expect(text()).not.toContain('Could not load this')
    })

    it('leaves the loading state when the read itself fails', async () => {
        actions.readScheduleAction.mockRejectedValue(new Error('network'))
        await openOn({ agentId: 'agent-1', kind: 'routine', slug: 'digest', name: 'Daily digest' })
        expect(text()).toContain('Could not load this')
        expect(button('Open in Scheduled')).toBeUndefined()
    })
})
