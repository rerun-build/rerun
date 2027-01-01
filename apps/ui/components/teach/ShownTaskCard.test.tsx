// @vitest-environment happy-dom
import type { TaughtStep, TaughtTask } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { deleteTaughtTaskAction, readTaughtRunAction, readTaughtTaskAction, runTaughtTaskAction, saveTaughtTaskAction } from '@/app/api/_actions/taught-tasks.actions'
import { MessageView } from '@/components/chat/MessageView'
import { LiveTaskRun, useLiveTaskRun } from '@/components/teach/LiveTaskRun'
import { TaskConversationContext } from '@/components/teach/task-conversation'
import { openAgentConversation } from '@/lib/notifications/open-conversation'
import { useDesktopStore } from '@/stores/desktop.store'
import { useTaughtTasksStore } from '@/stores/taught-tasks.store'

vi.mock('@/app/api/_actions/taught-tasks.actions', () => ({ deleteTaughtTaskAction: vi.fn(), readTaughtRunAction: vi.fn(), readTaughtTaskAction: vi.fn(), runTaughtTaskAction: vi.fn(), saveTaughtTaskAction: vi.fn() }))
vi.mock('@/lib/notifications/open-conversation', () => ({ openAgentConversation: vi.fn(), openConversationFromNotification: vi.fn() }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/components/chat/ChatFace', () => ({ ChatFace: () => null }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

MotionGlobalConfig.skipAnimations = true

const AGENT = 'agent-1'
const SESSION = 'session-1'
const STEPS: TaughtStep[] = [
    { id: 'open', kind: 'open', target: 'calendar.example.com', url: 'https://calendar.example.com' },
    { id: 'title', kind: 'fill', target: 'Title', value: 'Weekly review' },
    { id: 'create', kind: 'click', target: 'Create' },
]
const AT = '2026-12-31T10:00:00.000Z'
const SAVED: TaughtTask = { slug: 'new-event', name: 'New event', saved: { steps: STEPS, changing: ['title'] }, draft: null, createdAt: AT, updatedAt: AT }
const DRAFT: TaughtTask = { ...SAVED, saved: null, draft: { steps: STEPS, changing: [] } }

let root: Root
let container: HTMLDivElement
let onMachine: TaughtTask | null

const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(20)))
// The first read of the file loads the hub's list of reads.
const readDone = async () => {
    await act(async () => void (await vi.dynamicImportSettled()))
    await settle()
}
const text = () => document.body.textContent ?? ''
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === label || b.textContent === label)

async function press(label: string) {
    const found = button(label)
    if (!found) throw new Error(`no button ${label} in ${text()}`)
    await act(async () => found.click())
    await settle()
}

const callOf = (call: object) => ({ id: 'a1', role: 'assistant', parts: [{ type: 'dynamic-tool', toolCallId: 'call-1', state: 'output-available', ...call }] }) as unknown as UIMessage
const SHOWN = callOf({ toolName: 'task_shown', input: { slug: 'new-event' }, output: 'ok' })
const ranWith = (result: object) => callOf({ toolName: 'task_run', input: { slug: 'new-event', values: [] }, output: JSON.stringify(result) })

async function read(message: UIMessage, sessionId: string | null = SESSION) {
    await act(async () => root.render(h(TaskConversationContext.Provider, { value: { agentId: AGENT, sessionId } }, h(MessageView, { message, agentId: AGENT, isActive: false }))))
    await readDone()
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
    vi.clearAllMocks()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    onMachine = SAVED
    vi.mocked(readTaughtTaskAction).mockImplementation(async () => onMachine)
    vi.mocked(runTaughtTaskAction).mockResolvedValue({ ok: true, conversationId: SESSION, toolCallId: 'run-1' })
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => {
        useDesktopStore.getState().close()
        useTaughtTasksStore.setState({ runs: {}, revisions: {} })
        root.unmount()
    })
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe('the card of a task shown to a coworker', () => {
    it('saves what was not gone through on the screen, then offers to run it', async () => {
        onMachine = DRAFT
        vi.mocked(saveTaughtTaskAction).mockImplementation(async () => ({ ok: true, task: (onMachine = SAVED) }))
        await read(SHOWN)
        expect(button('Run')).toBeUndefined()
        await press('Title: Weekly review')
        await press('Save task')
        expect(saveTaughtTaskAction).toHaveBeenCalledExactlyOnceWith(AGENT, 'new-event', { name: 'New event', changing: ['title'] })
        expect(button('Run')).toBeDefined()
    })

    it('asks for the values that change, then runs in this conversation', async () => {
        await read(SHOWN)
        await press('Run')
        expect(runTaughtTaskAction).not.toHaveBeenCalled()
        const field = [...document.querySelectorAll('input')].find(input => input.value === 'Weekly review')!
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Offsite')
            field.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await act(async () => field.closest('form')!.requestSubmit())
        await settle()
        expect(runTaughtTaskAction).toHaveBeenCalledExactlyOnceWith(AGENT, 'new-event', { Title: 'Offsite' }, SESSION)
        expect(useTaughtTasksStore.getState().runs[SESSION]).toEqual({ agentId: AGENT, slug: 'new-event', name: 'New event', toolCallId: 'run-1' })
        expect(openAgentConversation).not.toHaveBeenCalled()
    })

    it('runs at once when nothing changes', async () => {
        onMachine = { ...SAVED, saved: { steps: STEPS, changing: [] } }
        await read(SHOWN)
        await press('Run')
        expect(runTaughtTaskAction).toHaveBeenCalledExactlyOnceWith(AGENT, 'new-event', {}, SESSION)
    })

    it('puts a value back when the machine refused the change', async () => {
        vi.mocked(saveTaughtTaskAction).mockResolvedValue({ ok: false, error: 'down', code: 'generic' })
        await read(SHOWN)
        await press('Title: Weekly review')
        expect(saveTaughtTaskAction).toHaveBeenCalledWith(AGENT, 'new-event', { name: 'New event', changing: [] })
        expect(button('Title: Weekly review')!.getAttribute('aria-pressed')).toBe('true')
        expect(toast.error).toHaveBeenCalledOnce()
    })

    it('says the task is gone once it was deleted', async () => {
        vi.mocked(deleteTaughtTaskAction).mockImplementation(async () => {
            onMachine = null
            return { ok: true }
        })
        await read(SHOWN)
        await press('Delete task')
        await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button, [role="dialog"] button')].at(-1)!.click())
        await settle()
        expect(deleteTaughtTaskAction).toHaveBeenCalledExactlyOnceWith(AGENT, 'new-event')
        expect(button('Run')).toBeUndefined()
        expect(button('Show again')).toBeUndefined()
    })

    it('says a read that failed, and reads again', async () => {
        vi.mocked(readTaughtTaskAction).mockRejectedValueOnce(new Error('down'))
        await read(SHOWN)
        expect(button('Run')).toBeUndefined()
        await press('Try again')
        expect(button('Run')).toBeDefined()
    })

    it('stays a plain step in a transcript that is only read', async () => {
        await act(async () => root.render(h(MessageView, { message: SHOWN, agentId: AGENT, isActive: false })))
        await settle()
        expect(readTaughtTaskAction).not.toHaveBeenCalled()
    })
})

describe('a run that stopped', () => {
    it('names the field that is gone, and shows the task again in this conversation', async () => {
        await read(ranWith({ status: 'stopped', steps: [{ kind: 'fill', target: 'Title', status: 'failed', problem: 'missing' }], nothingSent: true }))
        expect(text()).toContain('“Title” not found')
        expect(text()).toContain('Nothing was sent.')
        await press('Show again')
        expect(useDesktopStore.getState()).toMatchObject({ agentId: AGENT, teach: { again: 'new-event', sessionId: SESSION } })
    })

    it('opens the screen to sign in again', async () => {
        await read(ranWith({ status: 'stopped', steps: [{ kind: 'click', target: 'Create', status: 'failed', problem: 'signedOut' }] }))
        expect(text()).toContain('Session expired')
        await press('Sign in')
        expect(useDesktopStore.getState().agentId).toBe(AGENT)
    })

    it('has nothing to press when the screen was in use', async () => {
        await read(ranWith({ status: 'refused', steps: [], cause: 'busy' }))
        expect(text()).toContain('The screen was in use')
        expect(button('Show again')).toBeUndefined()
    })
})

describe('a run in progress', () => {
    const RUN = { agentId: AGENT, slug: 'new-event', name: 'New event', toolCallId: 'run-1' }
    function Thread({ messages }: { messages: UIMessage[] }) {
        const run = useLiveTaskRun(SESSION, messages)
        return run ? h(LiveTaskRun, { run, sessionId: SESSION }) : null
    }
    const show = async (messages: UIMessage[]) => {
        await act(async () => root.render(h(Thread, { messages })))
        await readDone()
    }

    it('shows its steps as they are done, until the conversation holds them', async () => {
        vi.mocked(readTaughtRunAction).mockResolvedValue({ steps: [], done: false })
        useTaughtTasksStore.getState().started(SESSION, RUN)
        await show([])
        expect(text()).toContain('Run "New event"')
        expect(readTaughtRunAction).toHaveBeenCalledWith(AGENT, 'new-event', 'run-1')

        await show([callOf({ toolName: 'task_run', toolCallId: 'run-1', input: { slug: 'new-event' }, output: '{}' })])
        expect(text()).toBe('')
        expect(useTaughtTasksStore.getState().runs).toEqual({})
    })

    it('leaves once the machine forgot it', async () => {
        vi.mocked(readTaughtRunAction).mockResolvedValue(null)
        useTaughtTasksStore.getState().started(SESSION, RUN)
        await show([])
        expect(useTaughtTasksStore.getState().runs).toEqual({})
        expect(text()).toBe('')
    })
})
