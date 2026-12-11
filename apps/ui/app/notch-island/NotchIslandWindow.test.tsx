// @vitest-environment happy-dom
import { DESKTOP_SHELL_API_VERSION, type CoworkerDockNote, type NotchIslandView } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { InboxPeek } from '@/hooks/useInboxPeek'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))

const peekState: { current: InboxPeek } = { current: { state: 'loading' } }
const answer = vi.fn(async (text: string) => (text ? ('sent' as const) : ('stale' as const)))
// `readFor`: the note the peek was read for, when not the one asked for (a read that has not landed yet).
const readFor: { current: string | null } = { current: null }
vi.mock('@/hooks/useInboxPeek', () => ({
    useInboxPeek: (_target: unknown, _enabled: boolean, revision?: string) => ({ peek: peekState.current, peekRevision: readFor.current ?? revision, answer, decide: vi.fn() }),
}))

const played: string[] = []
vi.stubGlobal(
    'Audio',
    vi.fn(function (this: { src: string; volume: number; play: () => Promise<void> }, src: string) {
        this.src = src
        this.volume = 1
        this.play = async () => void played.push(src)
    })
)

const { NotchIslandWindow } = await import('./NotchIslandWindow')

let container: HTMLDivElement
let root: Root
let push: (view: NotchIslandView) => void

const island = { setInteractive: vi.fn(), setFocusable: vi.fn(), open: vi.fn(), openNote: vi.fn(), openChat: vi.fn(), markRead: vi.fn(), ask: vi.fn() }

const coworkers = [
    { id: 'lea', name: 'Léa', mood: 'waiting' as const, pending: 1, activity: { line: 'Q4 invoices', since: null } },
    { id: 'sam', name: 'Sam', mood: 'working' as const, pending: 0, activity: { line: 'Writing the weekly report', since: null } },
]

const viewWith = (notes: CoworkerDockNote[], sounds = true, workspaceKey = '7'): NotchIslandView => ({ state: { coworkers, notes, workspaceKey }, notch: { width: 186, height: 32 }, sounds, quickAskShortcut: 'Shift+Command+Space' })

// The island window opens at 10:02: only what a coworker said after that opens it.
const OPENED_AT = '2026-12-11T10:02:00Z'

const approval: CoworkerDockNote = { id: 'n1', agentId: 'lea', status: 'awaiting_approval', title: 'Q4 invoices', text: 'Send the invoices?', updatedAt: '2026-12-11T10:03:00Z', sessionId: 's1', engineSessionId: null }
const done: CoworkerDockNote = { id: 'done:sam', agentId: 'sam', status: 'done', title: 'Weekly report', text: null, updatedAt: '2026-12-11T10:05:00Z', sessionId: 's9', engineSessionId: null }

async function renderIsland(first: NotchIslandView) {
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        capabilities: ['notchIsland'],
        notchIsland: {
            get: async () => first,
            onChange: (callback: (view: NotchIslandView) => void) => {
                push = callback
                return () => {}
            },
            ...island,
        },
    } as unknown as typeof window.rerunShell
    await act(async () => root.render(createElement(NotchIslandWindow)))
}

async function publish(view: NotchIslandView) {
    await act(async () => push(view))
}

const button = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent?.includes(label))

MotionGlobalConfig.skipAnimations = true

const approvalPeek: InboxPeek = { state: 'ready', sessionId: 's1', peek: { pending: { kind: 'approval', toolCallId: 'call-1', input: { action: 'Send the Q4 invoices' } }, ask: 'Send the invoices?', before: null, proposal: null } }

beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(OPENED_AT))
    played.length = 0
    peekState.current = { state: 'loading' }
    readFor.current = null
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    vi.useRealTimers()
    container.remove()
    delete window.rerunShell
})

describe('NotchIslandWindow', () => {
    it('rests around the notch, and never opens for what was already there when it loaded', async () => {
        await renderIsland(viewWith([{ ...approval, updatedAt: '2026-12-11T09:00:00Z' }]))
        expect(container.querySelector('[data-island-shape]')).not.toBeNull()
        expect(button('allow')).toBeUndefined()
        expect(played).toEqual([])
    })

    it('opens on its own for a request that comes in, and sends the approval as the chat would', async () => {
        await renderIsland(viewWith([]))
        peekState.current = approvalPeek
        await publish(viewWith([approval]))
        expect(container.textContent).toContain('needsGo')
        expect(played).toEqual(['/sounds/island-request.wav'])
        await act(async () => button('allow')?.click())
        expect(answer).toHaveBeenCalledWith(expect.stringContaining('1. **APPROVED** — Send the Q4 invoices'))
        expect(button('allow')).toBeUndefined()
    })

    it('sends to the app a request it cannot answer', async () => {
        await renderIsland(viewWith([]))
        peekState.current = { state: 'ready', sessionId: 's1', peek: { pending: { kind: 'secret', toolCallId: 'call-2', input: {} }, ask: '', before: null, proposal: null } }
        await publish(viewWith([approval]))
        await act(async () => button('openInRerun')?.click())
        expect(island.openNote).toHaveBeenCalledWith('n1')
    })

    it('opens the conversation of a run that ended and marks it read', async () => {
        await renderIsland(viewWith([], false))
        await publish(viewWith([done], false))
        expect(played).toEqual([])
        await act(async () => button('clickToOpen')?.click())
        expect(island.openChat).toHaveBeenCalledWith('sam', 's9')
        expect(island.markRead).toHaveBeenCalledWith('done:sam')
    })

    it('opens for nothing that waited in the workspace the main window moves to', async () => {
        await renderIsland(viewWith([]))
        vi.setSystemTime(new Date('2026-12-11T10:10:00Z'))
        await publish(viewWith([{ ...approval, updatedAt: '2026-12-11T10:05:00Z' }], true, '8'))
        expect(container.textContent).not.toContain('needsGo')
        expect(played).toEqual([])
    })

    it('keeps a request on screen while a run ends, then shows the run once the request is answered', async () => {
        await renderIsland(viewWith([]))
        peekState.current = approvalPeek
        await publish(viewWith([approval]))
        await publish(viewWith([approval, done]))
        expect(container.textContent).toContain('needsGo')
        expect(container.textContent).not.toContain('finished')
        await act(async () => button('allow')?.click())
        expect(answer).toHaveBeenCalledTimes(1)
        expect(container.textContent).toContain('finished')
    })

    it('never answers a request with the read of the one before it', async () => {
        await renderIsland(viewWith([]))
        peekState.current = approvalPeek
        readFor.current = 'n0@2026-12-11T10:01:00Z'
        await publish(viewWith([approval]))
        expect(button('allow')?.disabled).toBe(true)
        await act(async () => button('allow')?.click())
        expect(answer).not.toHaveBeenCalled()
    })

    it('rings again for a second request of the same conversation', async () => {
        await renderIsland(viewWith([]))
        peekState.current = approvalPeek
        await publish(viewWith([approval]))
        await act(async () => button('allow')?.click())
        await publish(viewWith([{ ...approval, updatedAt: '2026-12-11T10:04:00Z' }]))
        expect(played).toEqual(['/sounds/island-request.wav', '/sounds/island-request.wav'])
    })

    it('picks an option with the key of its digit, whatever the keyboard prints on it', async () => {
        await renderIsland(viewWith([]))
        peekState.current = { state: 'ready', sessionId: 's1', peek: { pending: { kind: 'question', toolCallId: 'call-3', input: { question: 'Which format?', options: ['PDF', 'Notion'] } }, ask: '', before: null, proposal: null } }
        await publish(viewWith([{ ...approval, status: 'awaiting_question' }]))
        const shape = container.querySelector('[data-island-shape]') as Element
        await act(async () => shape.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '&', code: 'Digit1', metaKey: true })))
        expect(answer).toHaveBeenCalledWith(expect.stringContaining('PDF'))
    })

    it('takes the clicks only while the pointer is over the island', async () => {
        await renderIsland(viewWith([]))
        const shape = container.querySelector('[data-island-shape]') as Element
        await act(async () => shape.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
        expect(island.setInteractive).toHaveBeenLastCalledWith(true)
        await act(async () => container.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
        expect(island.setInteractive).toHaveBeenLastCalledWith(false)
    })
})
