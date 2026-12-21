// @vitest-environment happy-dom
import type { Meeting } from '@rerun/contracts'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const actions = vi.hoisted(() => ({ meetingAction: vi.fn(), leaveMeetingAction: vi.fn(), retryMeetingAction: vi.fn() }))
vi.mock('@/app/api/_actions/meetings.actions', () => actions)
// happy-dom cancels the animations of the list and of the summary: drawn without them here.
vi.mock('@rerun/ui/motion', async original => ({
    ...(await original<object>()),
    AnimatedList: ({ className, children }: { className?: string; children: ReactNode }) => createElement('ol', { className }, children),
    AnimatedListItem: ({ className, children }: { className?: string; children: ReactNode }) => createElement('li', { className }, children),
    Appear: ({ show = true, children }: { show?: boolean; children: ReactNode }) => (show ? createElement('div', null, children) : null),
}))

const { MeetingCard } = await import('./MeetingCard')

const STARTED = { meetingId: 'm1', agentId: 'a1', provider: 'meet' as const, title: 'Weekly pipeline review', url: 'https://meet.google.com/abc-defg-hij' }
const meeting = (patch: Partial<Meeting>): Meeting => ({ id: 'm1', agentId: 'a1', provider: 'meet', title: 'Weekly pipeline review', url: STARTED.url, state: 'live', events: [], ...patch })

let container: HTMLDivElement
let root: Root

const flush = () =>
    act(async () => {
        for (let i = 0; i < 5; i++) await Promise.resolve()
    })

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

async function render() {
    act(() => root.render(createElement(MeetingCard, { started: STARTED })))
    await flush()
}

const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? [...container.querySelectorAll('button')].find(b => b.textContent === label) ?? null

describe('MeetingCard', () => {
    it('shows the call as it goes, and takes the coworker out of it on Leave', async () => {
        actions.meetingAction.mockResolvedValue({ ok: true, meeting: meeting({ events: [{ at: '2026-12-17T14:00:00.000Z', kind: 'waiting' }, { at: '2026-12-17T14:01:00.000Z', kind: 'admitted' }] }) })
        actions.leaveMeetingAction.mockResolvedValue({ ok: true, meeting: meeting({ state: 'ended', events: [{ at: '2026-12-17T14:42:00.000Z', kind: 'left' }] }) })
        await render()

        expect(actions.meetingAction).toHaveBeenCalledWith('a1', 'm1')
        expect(container.textContent).toContain('Weekly pipeline review')
        expect(container.textContent).toContain('Let in')
        act(() => button('Leave')?.click())
        await flush()
        expect(actions.leaveMeetingAction).toHaveBeenCalledWith('a1', 'm1')
        expect(container.textContent).toContain('Left')
        expect(button('Leave')).toBeNull()
    })

    it('says why it could not join, and sends it back on Try again', async () => {
        actions.meetingAction.mockResolvedValue({ ok: true, meeting: meeting({ state: 'failed', failure: 'denied', events: [{ at: '2026-12-17T14:10:00.000Z', kind: 'failed' }] }) })
        actions.retryMeetingAction.mockResolvedValue({ ok: true, meeting: meeting({ state: 'joining', events: [] }) })
        await render()

        expect(container.textContent).toContain("The host didn't let it in")
        act(() => button('Try again')?.click())
        await flush()
        expect(actions.retryMeetingAction).toHaveBeenCalledWith('a1', 'm1')
    })

    it('shows the summary and the actions once the call is over', async () => {
        actions.meetingAction.mockResolvedValue({ ok: true, meeting: meeting({ state: 'ended', elapsedMs: 42 * 60_000, events: [{ at: '2026-12-17T14:42:00.000Z', kind: 'left' }, { at: '2026-12-17T14:44:00.000Z', kind: 'recapSent' }], recap: { summary: 'Renewal pushed to January.', actions: ['Send Acme the offer', 'Post the SDR job'] } }) })
        await render()

        expect(container.textContent).toContain('Renewal pushed to January.')
        expect(container.textContent).toContain('2 actions')
        expect(container.textContent).toContain('Google Meet · 42')
    })
})
