// @vitest-environment happy-dom
import { FOREMAN_AGENT_ID, type TaughtStep, type TaughtTask, type TeachState } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { deleteTaughtTaskAction, discardTeachingAction, listTaughtTasksAction, readTeachingAction, saveTaughtTaskAction, startTeachingAction, stopTeachingAction } from '@/app/api/_actions/taught-tasks.actions'
import { AgentDesktopView } from '@/components/desktop/AgentDesktopView'
import { useDesktopStore } from '@/stores/desktop.store'

vi.mock('@novnc/novnc/lib/rfb', () => ({
    default: class FakeRfb extends EventTarget {
        focus() {}
        disconnect() {}
    },
}))
vi.mock('@/app/api/_actions/desktop.actions', () => ({ startTakeoverAction: async () => ({ ok: true }), finishTakeoverAction: async () => ({ ok: true, url: null }), launchDesktopAppAction: async () => ({ ok: true }) }))
vi.mock('@/app/api/_actions/taught-tasks.actions', () => ({
    deleteTaughtTaskAction: vi.fn(),
    discardTeachingAction: vi.fn(),
    listTaughtTasksAction: vi.fn(),
    readTaughtTaskAction: vi.fn(),
    readTaughtRunAction: vi.fn(),
    readTeachingAction: vi.fn(),
    runTaughtTaskAction: vi.fn(),
    saveTaughtTaskAction: vi.fn(),
    startTeachingAction: vi.fn(),
    stopTeachingAction: vi.fn(),
}))
vi.mock('@/lib/desktop/open-desktop', () => ({ openDesktop: async () => ({ ok: true, socketUrl: 'wss://hub.test/desktop', dock: true }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

MotionGlobalConfig.skipAnimations = true

const STARTED = '2026-12-31T10:00:00.000Z'
const STEPS: TaughtStep[] = [
    { id: 'open', kind: 'open', target: 'calendar.example.com', url: 'https://calendar.example.com' },
    { id: 'starts', kind: 'fill', target: 'Starts', value: 'Jan 12, 2027' },
]
const DRAFT: TaughtTask = { slug: 'new-event', name: 'New event', saved: null, draft: { steps: STEPS, changing: [] }, createdAt: STARTED, updatedAt: '2026-12-31T10:01:00.000Z' }

let root: Root
let container: HTMLDivElement
let teaching: TeachState | null

const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(20)))
const seconds = (count: number) => act(async () => void (await vi.advanceTimersByTimeAsync(count * 1000)))
const text = () => document.body.textContent ?? ''
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === label || b.textContent === label)

async function press(label: string) {
    const found = button(label)
    if (!found) throw new Error(`no button ${label}`)
    await act(async () => found.click())
    await settle()
}

async function open(openView: () => void) {
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    act(openView)
    await act(async () => root.render(createElement(AgentDesktopView)))
    await act(async () => void (await vi.dynamicImportSettled()))
    await settle()
}

const openToTeach = (request = {}) => open(() => useDesktopStore.getState().openTeach(FOREMAN_AGENT_ID, request))

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
    vi.clearAllMocks()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    teaching = { startedAt: STARTED, steps: [] }
    vi.mocked(listTaughtTasksAction).mockResolvedValue([])
    vi.mocked(startTeachingAction).mockImplementation(async () => ({ ok: true, teaching }))
    vi.mocked(readTeachingAction).mockImplementation(async () => teaching)
    vi.mocked(stopTeachingAction).mockResolvedValue({ ok: true, task: DRAFT })
    vi.mocked(discardTeachingAction).mockResolvedValue({ ok: true })
    vi.mocked(saveTaughtTaskAction).mockResolvedValue({ ok: true, task: { ...DRAFT, saved: DRAFT.draft, draft: null } })
})

afterEach(async () => {
    await act(async () => {
        useDesktopStore.getState().close()
        root.unmount()
    })
    container.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe('AgentDesktopView, a task shown to the coworker', () => {
    it('offers it only on a machine that can be shown one', async () => {
        vi.mocked(listTaughtTasksAction).mockResolvedValue(null)
        await open(() => useDesktopStore.getState().openDesktop(FOREMAN_AGENT_ID))
        expect(button('Show a task')).toBeUndefined()
        expect(startTeachingAction).not.toHaveBeenCalled()
    })

    it('watches from the notch, writes the steps as they are done, then saves what was gone through', async () => {
        await open(() => useDesktopStore.getState().openDesktop(FOREMAN_AGENT_ID))
        await press('Show a task')
        expect(startTeachingAction).toHaveBeenCalledWith(FOREMAN_AGENT_ID, { again: undefined, sessionId: undefined })

        teaching = { startedAt: STARTED, steps: STEPS }
        await seconds(2)
        expect(text()).toContain('Starts')

        await press('Stop')
        expect(document.querySelector<HTMLInputElement>('input')!.value).toBe('New event')
        await act(async () => [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Jan 12, 2027'))!.click())
        await press('Save task')
        expect(saveTaughtTaskAction).toHaveBeenCalledWith(FOREMAN_AGENT_ID, 'new-event', { name: 'New event', changing: ['starts'] })
        expect(useDesktopStore.getState().agentId).toBeNull()
    })

    it('starts by itself when it was opened to be shown a task, in the conversation it came from', async () => {
        await openToTeach({ again: 'new-event', sessionId: 'session-1' })
        expect(startTeachingAction).toHaveBeenCalledExactlyOnceWith(FOREMAN_AGENT_ID, { again: 'new-event', sessionId: 'session-1' })
    })

    it('goes through what the machine kept when it ended by itself', async () => {
        await openToTeach()
        teaching = null
        vi.mocked(listTaughtTasksAction).mockResolvedValue([{ ...DRAFT, slug: 'older', name: 'Older', updatedAt: '2026-12-30T10:00:00.000Z' }, DRAFT])
        await seconds(2)
        expect(document.querySelector<HTMLInputElement>('input')!.value).toBe('New event')
        expect(stopTeachingAction).not.toHaveBeenCalled()
    })

    it('keeps nothing of a task given up', async () => {
        await openToTeach()
        await press('Discard')
        expect(discardTeachingAction).toHaveBeenCalledWith(FOREMAN_AGENT_ID)
        expect(button('Stop')).toBeUndefined()
        expect(deleteTaughtTaskAction).not.toHaveBeenCalled()
    })

    it('stops the recording when the person leaves the screen', async () => {
        await openToTeach()
        await act(async () => useDesktopStore.getState().close())
        await settle()
        expect(stopTeachingAction).toHaveBeenCalledExactlyOnceWith(FOREMAN_AGENT_ID)
    })

    it('stays on the screen when the coworker is using it', async () => {
        vi.mocked(startTeachingAction).mockResolvedValue({ ok: false, error: 'busy', code: 'coworkerScreenBusy' })
        await openToTeach()
        expect(button('Stop')).toBeUndefined()
        expect(button('Show a task')).toBeDefined()
    })
})
