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

// What the person's notification settings let the island do.
const alertPrefs = { opens: true, sound: true, loud: [] as string[], fails: false, reads: 0 }
vi.mock('@/app/api/_actions/notifications.actions', () => ({
    islandAlertPrefsAction: async () => {
        alertPrefs.reads++
        if (alertPrefs.fails) throw new Error('offline')
        return { opens: alertPrefs.opens, sound: alertPrefs.sound, loud: alertPrefs.loud }
    },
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

// The build the island's page was loaded from.
vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', 'build-loaded')

const { NotchIslandWindow } = await import('./NotchIslandWindow')
const { VERSION_CHECK_INTERVAL_MS } = await import('@/components/deploy-update/deployed-build')

let container: HTMLDivElement
let root: Root
let push: (view: NotchIslandView) => void

const island = { setInteractive: vi.fn(), setFocusable: vi.fn(), open: vi.fn(), openNote: vi.fn(), openChat: vi.fn(), markRead: vi.fn(), ask: vi.fn(), move: vi.fn() }

const coworkers = [
    { id: 'lea', name: 'Léa', mood: 'waiting' as const, pending: 1, activity: { line: 'Q4 invoices', since: null } },
    { id: 'sam', name: 'Sam', mood: 'working' as const, pending: 0, activity: { line: 'Writing the weekly report', since: null } },
]

const viewWith = (notes: CoworkerDockNote[], sounds = true, workspaceKey = '7'): NotchIslandView => ({ state: { coworkers, notes, workspaceKey }, notch: { width: 186, height: 32 }, sounds, quickAskShortcut: 'Shift+Command+Space' })

// The island window opens at 10:02: only what a coworker said after that opens it.
const OPENED_AT = '2026-12-11T10:02:00Z'

const approval: CoworkerDockNote = { id: 'n1', agentId: 'lea', status: 'awaiting_approval', title: 'Q4 invoices', text: 'Send the invoices?', updatedAt: '2026-12-11T10:03:00Z', sessionId: 's1', engineSessionId: null }
const done: CoworkerDockNote = { id: 'done:sam', agentId: 'sam', status: 'done', title: 'Weekly report', text: null, updatedAt: '2026-12-11T10:05:00Z', sessionId: 's9', engineSessionId: null }

async function renderIsland(first: NotchIslandView, capabilities: string[] = ['notchIsland']) {
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        capabilities,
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
const dismissButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="dismiss"]')

async function pointAtIsland() {
    const shape = container.querySelector('[data-island-shape]') as Element
    await act(async () => shape.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
}

MotionGlobalConfig.skipAnimations = true

const question: CoworkerDockNote = { id: 'n2', agentId: 'lea', status: 'awaiting_question', title: 'Travel', text: 'Book the flight?', updatedAt: '2026-12-11T10:04:00Z', sessionId: 's2', engineSessionId: null }
const questionPeek = (input: Record<string, unknown>): InboxPeek => ({ state: 'ready', sessionId: 's2', peek: { pending: { kind: 'question', toolCallId: 'call-q', input }, ask: '', before: null, proposal: null } })
// A request only the app can answer: the island shows its note's own text and Open in Rerun.
const secretPeek: InboxPeek = { state: 'ready', sessionId: 's1', peek: { pending: { kind: 'secret', toolCallId: 'call-s', input: {} }, ask: '', before: null, proposal: null } }

const approvalPeek: InboxPeek = { state: 'ready', sessionId: 's1', peek: { pending: { kind: 'approval', toolCallId: 'call-1', input: { action: 'Send the Q4 invoices' } }, ask: 'Send the invoices?', before: null, proposal: null } }

beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(OPENED_AT))
    played.length = 0
    Object.assign(alertPrefs, { opens: true, sound: true, loud: [], fails: false, reads: 0 })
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

    // RER-1344: notifications on « Nothing », and the island still opened and rang for every request.
    it('neither opens nor rings when the person is notified of nothing', async () => {
        alertPrefs.opens = false
        alertPrefs.sound = false
        await renderIsland(viewWith([]))
        peekState.current = approvalPeek
        await publish(viewWith([approval]))
        expect(button('allow')).toBeUndefined()
        expect(played).toEqual([])
    })

    it('opens without a sound when the person turned the sound of notifications off', async () => {
        alertPrefs.sound = false
        await renderIsland(viewWith([]))
        peekState.current = approvalPeek
        await publish(viewWith([approval]))
        expect(button('allow')).toBeDefined()
        expect(played).toEqual([])
    })

    it('still opens for a coworker set to All activity when the person is notified of nothing', async () => {
        Object.assign(alertPrefs, { opens: false, loud: ['sam'] })
        await renderIsland(viewWith([], false))
        peekState.current = approvalPeek
        await publish(viewWith([approval], false))
        expect(container.textContent).not.toContain('needsGo')
        await publish(viewWith([approval, done], false))
        expect(container.textContent).toContain('finished')
    })

    it('reads the settings only as notes come in, once for a burst of them', async () => {
        await renderIsland(viewWith([]))
        await publish(viewWith([]))
        expect(alertPrefs.reads).toBe(0)
        peekState.current = approvalPeek
        await publish(viewWith([approval]))
        await publish(viewWith([approval, done]))
        expect(alertPrefs.reads).toBe(1)
    })

    it('shows the request without a sound when the settings cannot be read', async () => {
        alertPrefs.fails = true
        await renderIsland(viewWith([]))
        peekState.current = approvalPeek
        await publish(viewWith([approval]))
        expect(button('allow')).toBeDefined()
        expect(played).toEqual([])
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

    it('answers a choice between three variants and none of them, ⌘4 included', async () => {
        await renderIsland(viewWith([]))
        peekState.current = questionPeek({ questions: [{ header: 'SYN-1924', question: 'Which variant do you keep?', options: ['A', 'B', 'C', 'None'] }] })
        await publish(viewWith([question]))
        expect(button('openInRerun')).toBeUndefined()
        expect(button('None')).toBeDefined()
        await pointAtIsland()
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '4', code: 'Digit4', metaKey: true })))
        expect(answer).toHaveBeenCalledWith(expect.stringContaining('None'))
    })

    it('folds a request away with its close button, without answering it nor opening the app', async () => {
        await renderIsland(viewWith([]))
        peekState.current = secretPeek
        await publish(viewWith([question]))
        expect(container.textContent).toContain('Book the flight?')
        await act(async () => dismissButton()?.click())
        expect(container.textContent).not.toContain('Book the flight?')
        expect(answer).not.toHaveBeenCalled()
        expect(island.openNote).not.toHaveBeenCalled()
    })

    it('folds a request away with Escape under the pointer, even one only the app can answer', async () => {
        await renderIsland(viewWith([]))
        peekState.current = secretPeek
        await publish(viewWith([question]))
        await pointAtIsland()
        expect(island.setFocusable).toHaveBeenLastCalledWith(true)
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
        expect(container.textContent).not.toContain('Book the flight?')
        expect(island.setFocusable).toHaveBeenLastCalledWith(false)
        expect(island.openNote).not.toHaveBeenCalled()
    })

    it('shows the next request once the first is folded away, and never brings the first back', async () => {
        await renderIsland(viewWith([]))
        peekState.current = secretPeek
        await publish(viewWith([approval, question]))
        expect(container.textContent).toContain('Send the invoices?')
        await act(async () => dismissButton()?.click())
        expect(container.textContent).toContain('Book the flight?')
        await publish(viewWith([approval, question]))
        expect(container.textContent).not.toContain('Send the invoices?')
    })

    it('folds only one request away for a held Escape or a double click', async () => {
        await renderIsland(viewWith([]))
        peekState.current = secretPeek
        await publish(viewWith([approval, question]))
        await pointAtIsland()
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', repeat: true })))
        expect(container.textContent).toContain('Book the flight?')
        await act(async () => dismissButton()?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })))
        expect(container.textContent).toContain('Book the flight?')
    })

    it('rests once a request is folded away under the pointer, and opens again when the pointer comes back', async () => {
        await renderIsland(viewWith([]))
        const shape = container.querySelector('[data-island-shape]') as Element
        // Longer than the hover's open delay (90 ms), shorter than its close delay (220 ms).
        const settle = (ms = 120) => act(async () => new Promise(resolve => setTimeout(resolve, ms)))
        await act(async () => shape.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })))
        await settle()
        expect(container.textContent).toContain('askChief')
        peekState.current = secretPeek
        await publish(viewWith([question]))
        await act(async () => dismissButton()?.click())
        // The browser enters the shape again once the card is taken from under the pointer.
        await act(async () => shape.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })))
        await settle()
        expect(container.textContent).not.toContain('askChief')
        // The shape shrinks away from the pointer: it does not open again while the hover winds down.
        await act(async () => shape.dispatchEvent(new PointerEvent('pointerout', { bubbles: true })))
        await settle()
        expect(container.textContent).not.toContain('askChief')
        await settle(150)
        await act(async () => shape.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })))
        await settle()
        expect(container.textContent).toContain('askChief')
    })

    it('takes the clicks only while the pointer is over the island', async () => {
        await renderIsland(viewWith([]))
        const shape = container.querySelector('[data-island-shape]') as Element
        await act(async () => shape.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
        expect(island.setInteractive).toHaveBeenLastCalledWith(true)
        await act(async () => container.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
        expect(island.setInteractive).toHaveBeenLastCalledWith(false)
    })

    describe('on a screen without a notch', () => {
        const settle = (ms = 120) => act(async () => new Promise(resolve => setTimeout(resolve, ms)))
        const floating = (x?: number): NotchIslandView => ({ ...viewWith([]), notch: null, ...(x === undefined ? {} : { x }) })
        const grip = () => container.querySelector<HTMLButtonElement>('button[aria-label="move"]')
        const slot = () => container.querySelector<HTMLElement>('[data-island-slot]')

        async function openIsland() {
            const shape = container.querySelector('[data-island-shape]') as Element
            await act(async () => shape.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })))
            await settle()
        }

        beforeEach(() => {
            Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1440 })
        })

        afterEach(() => {
            delete (document.documentElement as { clientWidth?: number }).clientWidth
        })

        it('slides the bar along the top edge by its grip, and keeps the pointer while it is dragged', async () => {
            await renderIsland(floating(0.5), ['notchIsland', 'notchIslandMove'])
            expect(slot()?.style.left).toContain('0.5 *')
            expect(grip()).toBeNull()
            await openIsland()
            expect(slot()?.className).toContain('transition-[left]')
            await act(async () => grip()?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 720 })))
            expect(island.setInteractive).toHaveBeenLastCalledWith(true)
            await act(async () => window.dispatchEvent(new PointerEvent('pointermove', { clientX: 920 })))
            // Glued to the pointer while it is dragged.
            expect(slot()?.className).not.toContain('transition-[left]')
            await act(async () => window.dispatchEvent(new PointerEvent('pointerup', { clientX: 920 })))
            expect(slot()?.className).toContain('transition-[left]')
            // 1440 pt wide, 240 pt kept from each edge: 200 pt to the right of the middle.
            expect(island.move).toHaveBeenCalledTimes(1)
            expect(island.move.mock.calls[0]?.[0]).toBeCloseTo(680 / 960, 5)
            expect(slot()?.style.left).toContain(`${680 / 960} *`)
        })

        it('stands where it was put, and goes back to the middle on a double click of its grip', async () => {
            await renderIsland(floating(0.9), ['notchIsland', 'notchIslandMove'])
            expect(slot()?.style.left).toContain('0.9 *')
            await openIsland()
            await act(async () => grip()?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
            expect(island.move).toHaveBeenCalledWith(0.5)
            expect(slot()?.style.left).toContain('0.5 *')
        })

        it('follows a new place the app publishes, after it was moved here', async () => {
            await renderIsland(floating(0.9), ['notchIsland', 'notchIslandMove'])
            await openIsland()
            await act(async () => grip()?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
            expect(slot()?.style.left).toContain('0.5 *')
            await publish(floating(0.2))
            expect(slot()?.style.left).toContain('0.2 *')
        })

        it('stays open and keeps the clicks when a click is let go on it, for the second click of a double click', async () => {
            await renderIsland(floating(0.9), ['notchIsland', 'notchIslandMove'])
            await openIsland()
            const shape = container.querySelector('[data-island-shape]') as Element
            await act(async () => shape.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
            const leave = async () => {
                await act(async () => shape.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, clientX: 1100, clientY: 20 })))
                await act(async () => document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { clientX: 1100, clientY: 20 })))
                await settle(400)
            }
            // What a Mac sends as a click is let go on the panel: a leave, with the pointer still on the island.
            // jsdom lays nothing out, so it has no `elementFromPoint` of its own.
            document.elementFromPoint ??= () => null
            const pointedAt = vi.spyOn(document, 'elementFromPoint').mockReturnValue(grip())
            await leave()
            expect(grip()).not.toBeNull()
            expect(island.setInteractive).toHaveBeenLastCalledWith(true)
            pointedAt.mockReturnValue(null)
            await leave()
            expect(grip()).toBeNull()
            expect(island.setInteractive).toHaveBeenLastCalledWith(false)
            pointedAt.mockRestore()
        })

        it('a click on the grip moves nothing', async () => {
            await renderIsland(floating(0.5), ['notchIsland', 'notchIslandMove'])
            await openIsland()
            await act(async () => grip()?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 720 })))
            await act(async () => window.dispatchEvent(new PointerEvent('pointermove', { clientX: 722 })))
            await act(async () => window.dispatchEvent(new PointerEvent('pointerup', { clientX: 722 })))
            expect(island.move).not.toHaveBeenCalled()
        })

        it('stays in the middle with no grip in an app that cannot move it', async () => {
            await renderIsland(floating(), ['notchIsland'])
            await openIsland()
            expect(container.textContent).toContain('askChief')
            expect(grip()).toBeNull()
            expect(slot()).toBeNull()
        })

        it('never shows the grip around a notch', async () => {
            await renderIsland(viewWith([]), ['notchIsland', 'notchIslandMove'])
            await openIsland()
            expect(container.textContent).toContain('askChief')
            expect(grip()).toBeNull()
            expect(slot()).toBeNull()
        })
    })

    describe('after a deploy', () => {
        const reload = vi.fn()
        const fetchBefore = globalThis.fetch
        const serverRuns = (buildSha: string) => void (globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ buildSha }) })) as unknown as typeof fetch)
        const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
        const waitForTheCheck = () => wait(VERSION_CHECK_INTERVAL_MS)
        // How long the island rests before it reloads.
        const REST_MS = 10_000

        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
            vi.setSystemTime(new Date(OPENED_AT))
            vi.spyOn(window.location, 'reload').mockImplementation(reload)
            sessionStorage.clear()
        })

        afterEach(() => {
            globalThis.fetch = fetchBefore
        })

        it('reloads once it has rested a few seconds after the server runs another build', async () => {
            serverRuns('build-deployed')
            await renderIsland(viewWith([]))
            await waitForTheCheck()
            expect(reload).not.toHaveBeenCalled()
            await wait(REST_MS)
            expect(reload).toHaveBeenCalledTimes(1)
            await waitForTheCheck()
            expect(reload).toHaveBeenCalledTimes(1)
        })

        it('stays as it is while the server runs the build it was loaded from', async () => {
            serverRuns('build-loaded')
            await renderIsland(viewWith([]))
            await waitForTheCheck()
            await wait(REST_MS)
            expect(reload).not.toHaveBeenCalled()
        })

        it('never reloads under a request, nor right after it goes', async () => {
            serverRuns('build-deployed')
            await renderIsland(viewWith([]))
            await waitForTheCheck()
            peekState.current = secretPeek
            await publish(viewWith([question]))
            await wait(REST_MS - 1_000)
            expect(reload).not.toHaveBeenCalled()
            await act(async () => dismissButton()?.click())
            await wait(REST_MS - 100)
            expect(reload).not.toHaveBeenCalled()
            await wait(100)
            expect(reload).toHaveBeenCalledTimes(1)
        })

        it('waits for the pointer to leave, then rests again before it reloads', async () => {
            serverRuns('build-deployed')
            await renderIsland(viewWith([]))
            await waitForTheCheck()
            await pointAtIsland()
            await wait(30_000)
            expect(reload).not.toHaveBeenCalled()
            await act(async () => container.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
            await wait(REST_MS - 100)
            expect(reload).not.toHaveBeenCalled()
            await wait(100)
            expect(reload).toHaveBeenCalledTimes(1)
        })
    })

    describe('a request left alone', () => {
        const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
            vi.setSystemTime(new Date(OPENED_AT))
        })

        it('folds away after ten seconds, without answering it nor opening the app', async () => {
            await renderIsland(viewWith([]))
            peekState.current = secretPeek
            await publish(viewWith([question]))
            await wait(9_900)
            expect(container.textContent).toContain('Book the flight?')
            await wait(100)
            expect(container.textContent).not.toContain('Book the flight?')
            expect(answer).not.toHaveBeenCalled()
            expect(island.openNote).not.toHaveBeenCalled()
        })

        it('stays open while the pointer is over it, then folds away once the pointer leaves', async () => {
            await renderIsland(viewWith([]))
            peekState.current = secretPeek
            await publish(viewWith([question]))
            await pointAtIsland()
            await wait(30_000)
            expect(container.textContent).toContain('Book the flight?')
            await act(async () => container.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
            await wait(10_000)
            expect(container.textContent).not.toContain('Book the flight?')
        })

        it('gives its turn to the next request', async () => {
            await renderIsland(viewWith([]))
            peekState.current = secretPeek
            await publish(viewWith([approval, question]))
            await wait(10_000)
            expect(container.textContent).toContain('Book the flight?')
        })
    })
})
