// @vitest-environment happy-dom
import { COWORKER_DOCK_FOREMAN_ID, DESKTOP_SHELL_API_VERSION, type CoworkerDockView } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: { agents: [] }) => unknown) => select({ agents: [] }) }))
vi.mock('@/app/api/_actions/dock-chat.actions', () => ({ listDockChatsAction: vi.fn(async () => []) }))

// The build the dock's page was loaded from.
vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', 'build-loaded')

const { CoworkerDock } = await import('./CoworkerDock')
const { VERSION_CHECK_INTERVAL_MS } = await import('@/components/deploy-update/deployed-build')

let container: HTMLDivElement
let root: Root

const shellDock = { open: vi.fn(), setFocusable: vi.fn(), setInteractiveRegions: vi.fn() }

// The dock window has no board of its own: what it draws is only what the shell hands it.
async function renderDock(view: CoworkerDockView, capabilities: string[] = ['coworkerDock']) {
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        capabilities,
        coworkerDock: { get: async () => view, onChange: () => () => {}, setInteractive: () => {}, ...shellDock },
    } as unknown as typeof window.rerunShell
    await act(async () => root.render(createElement(CoworkerDock)))
}

const withForeman: CoworkerDockView = {
    state: {
        coworkers: [
            { id: COWORKER_DOCK_FOREMAN_ID, name: 'Chief of Staff', mood: 'idle', pending: 0 },
            { id: 'scout', name: 'Scout', mood: 'idle', pending: 0 },
        ],
        createBlockedReason: null,
    },
    edge: 'right',
    collapsed: false,
    y: 0.5,
    maxHeight: null,
}

async function clickForeman() {
    const button = container.querySelector('[data-dock-foreman]')?.closest('button')
    await act(async () => button?.click())
}

const buddyOf = (id: string) => container.querySelector(`[data-coworker="${id}"]`)

// happy-dom rejects the animation the card leaves on when it unmounts.
MotionGlobalConfig.skipAnimations = true

beforeEach(() => {
    vi.clearAllMocks()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    delete window.rerunShell
})

describe('CoworkerDock', () => {
    it('dresses each buddy in the look its coworker was given, and leaves the others hashed', async () => {
        await renderDock({
            state: {
                coworkers: [
                    { id: 'dressed', name: 'Dressed', mood: 'idle', pending: 0, look: { eyes: 'heart', mouth: 'cat', color: '#00b862', material: 'fluffy' } },
                    { id: 'plain', name: 'Plain', mood: 'idle', pending: 0 },
                ],
                createBlockedReason: null,
            },
            edge: 'right',
            collapsed: false,
            y: 0.5,
            maxHeight: null,
        })

        expect(buddyOf('dressed')?.querySelector('svg')).not.toBeNull()
        expect(buddyOf('dressed')?.innerHTML).toContain('#00b862')
        expect(buddyOf('dressed')?.innerHTML).toContain('feTurbulence')
        expect(buddyOf('plain')?.innerHTML).not.toContain('feTurbulence')
    })

    it('keeps the hashed look for a look this page cannot draw', async () => {
        await renderDock({
            state: {
                coworkers: [{ id: 'newer', name: 'Newer', mood: 'idle', pending: 0, look: { eyes: 'heart', mouth: 'cat', color: '#00b862', material: 'velvet' } as never }],
                createBlockedReason: null,
            },
            edge: 'right',
            collapsed: false,
            y: 0.5,
            maxHeight: null,
        })

        expect(buddyOf('newer')?.querySelector('svg')).not.toBeNull()
        expect(buddyOf('newer')?.innerHTML).not.toContain('#00b862')
    })

    it('opens the Chief of Staff’s card on the dock, without bringing the app up', async () => {
        await renderDock(withForeman, ['coworkerDock', 'coworkerDockNotes'])
        await clickForeman()
        expect(shellDock.open).not.toHaveBeenCalled()
        expect(shellDock.setFocusable).toHaveBeenLastCalledWith(true)
    })

    it('opens the Chief of Staff in the app from a shell without the notes', async () => {
        await renderDock(withForeman)
        await clickForeman()
        expect(shellDock.open).toHaveBeenCalledWith(COWORKER_DOCK_FOREMAN_ID)
    })

    describe('its grip', () => {
        const press = (init: PointerEventInit) => act(async () => void container.querySelector('.cursor-grab')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, ...init })))
        const takesClicks = () => shellDock.setInteractiveRegions.mock.lastCall?.[0]

        it('takes the clicks while it is dragged', async () => {
            await renderDock(withForeman, ['coworkerDock', 'coworkerDockNotes'])
            await press({ button: 0 })
            expect(takesClicks()).toBe(true)
        })

        it.each([
            ['a right click', { button: 2 }],
            ['a Control-click', { button: 0, ctrlKey: true }],
        ])('is not grabbed by %s, whose menu would keep the release to itself', async (_name, init) => {
            await renderDock(withForeman, ['coworkerDock', 'coworkerDockNotes'])
            await press(init)
            expect(takesClicks()).toBe(false)
        })
    })

    describe('after a deploy', () => {
        const REST_MS = 10_000
        const reload = vi.fn()
        const fetchBefore = globalThis.fetch
        const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
            vi.spyOn(window.location, 'reload').mockImplementation(reload)
            globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ buildSha: 'build-deployed' }) })) as unknown as typeof fetch
            sessionStorage.clear()
        })

        afterEach(() => {
            vi.useRealTimers()
            globalThis.fetch = fetchBefore
        })

        it('reloads once it has rested a few seconds', async () => {
            await renderDock(withForeman, ['coworkerDock', 'coworkerDockNotes'])
            await wait(VERSION_CHECK_INTERVAL_MS)
            expect(reload).not.toHaveBeenCalled()
            await wait(REST_MS)
            expect(reload).toHaveBeenCalledTimes(1)
        })

        it('never reloads under an open card', async () => {
            await renderDock(withForeman, ['coworkerDock', 'coworkerDockNotes'])
            await clickForeman()
            await wait(VERSION_CHECK_INTERVAL_MS + REST_MS)
            expect(reload).not.toHaveBeenCalled()
        })

        it('never reloads under the pointer', async () => {
            await renderDock(withForeman, ['coworkerDock', 'coworkerDockNotes'])
            await act(async () => void container.querySelector('.cursor-grab')?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })))
            await wait(VERSION_CHECK_INTERVAL_MS + REST_MS)
            expect(reload).not.toHaveBeenCalled()
        })
    })
})
