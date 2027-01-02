// @vitest-environment happy-dom
import type { TerminalTarget } from '@rerun/contracts'
import { act, useEffect, useImperativeHandle, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FLOATING_LAYER_ID } from '@/components/browser/floating-layer'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useBrowserWindowsStore } from '@/stores/browser-windows.store'
import { useForemanStore } from '@/stores/foreman.store'

import type { TerminalScreenProps } from './TerminalScreen'
import { TerminalWindowHost } from './TerminalWindowHost'
import { useOpenTerminal } from './TerminalWindowContext'
import type { TerminalStatus } from './types'

const openTerminal = vi.hoisted(() => vi.fn(async (_target: unknown) => ({ ok: true, socketUrl: 'wss://host.test/ws?ticket=x' })))
vi.mock('@/app/api/_actions/terminal.actions', () => ({ openTerminalAction: openTerminal }))

// What xterm and its socket do, left to the test: one entry per terminal still mounted.
type Screen = { says: (status: TerminalStatus) => void; focus: () => void; reconnect: () => void }
let screens: Screen[] = []
function FakeScreen({ connect, onStatus, ref }: TerminalScreenProps) {
    const [screen] = useState((): Screen => ({ says: onStatus, focus: vi.fn(), reconnect: vi.fn() }))
    useImperativeHandle(ref, () => ({ type: () => {}, arrow: () => {}, focus: screen.focus, reconnect: screen.reconnect }), [screen])
    useEffect(() => {
        screens.push(screen)
        void connect()
        return () => void (screens = screens.filter(other => other !== screen))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [screen])
    return <textarea data-screen />
}
vi.mock('next/dynamic', () => ({ default: () => (props: TerminalScreenProps) => <FakeScreen {...props} /> }))

// happy-dom's Web Animations reject on cancel, which motion does on every retarget.
for (const proto of [Element.prototype, HTMLElement.prototype]) Reflect.deleteProperty(proto, 'animate')

const STUDIO = '7c8a1c8e-54c5-4c47-9a0e-2f4f4a1f0a11'
const TARGETS: Record<string, TerminalTarget> = {
    render: { kind: 'computer', computerId: STUDIO, jobId: 'job-1' },
    'Studio PC': { kind: 'computer', computerId: STUDIO },
    'Workspace machine': { kind: 'machine' },
}

function Openers() {
    const open = useOpenTerminal()
    return Object.entries(TARGETS).map(([title, target]) => (
        <button key={title} type="button" data-open={title} onClick={event => open?.({ target, title, from: event.currentTarget })}>
            {title}
        </button>
    ))
}

let root: Root
const click = (selector: string) => act(async () => document.querySelector<HTMLElement>(selector)!.click())
const open = (title: string) => click(`[data-open="${title}"]`)
const press = (label: string) => click(`#${FLOATING_LAYER_ID} button[aria-label="${label}"]`)
const tabs = () => [...document.querySelectorAll('[role="tab"]')].map(tab => `${tab.textContent}${tab.getAttribute('aria-selected') === 'true' ? '*' : ''}`)
const frame = () => document.querySelector<HTMLElement>('[data-floating-window="terminals"] > section')
const says = (index: number, status: TerminalStatus) => act(async () => screens[index].says(status))
const gone = () => vi.waitFor(() => expect(frame()).toBeNull())
const escape = () => act(async () => void document.querySelector('[data-screen]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))

beforeEach(async () => {
    openTerminal.mockClear()
    screens = []
    useBrowserWindowsStore.setState({ windows: [], hosted: { files: null, terminals: null }, topZ: 0 })
    root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () =>
        root.render(
            <TooltipProvider>
                <TerminalWindowHost>
                    <Openers />
                </TerminalWindowHost>
                <div id={FLOATING_LAYER_ID} />
            </TooltipProvider>,
        ),
    )
})
afterEach(() => {
    act(() => root.unmount())
    document.body.innerHTML = ''
})

describe('the window of the terminals', () => {
    it('keeps what a terminal prints out of the session replays', async () => {
        await open('Workspace machine')
        expect(document.querySelector('[data-screen]')!.closest('.ph-no-capture')).not.toBeNull()
    })

    it('opens each job and each machine on its own tab, once, and keeps the others running', async () => {
        await open('render')
        await open('Workspace machine')
        await open('render')
        expect(tabs()).toEqual(['render*', 'Workspace machine'])
        expect(screens).toHaveLength(2)
        expect(openTerminal.mock.calls.map(([target]) => target)).toEqual([TARGETS.render, TARGETS['Workspace machine']])
    })

    it('opens a shell on the computer of the job on screen, under the name the shell gives', async () => {
        await open('render')
        await press('New terminal')
        expect(openTerminal).toHaveBeenLastCalledWith(TARGETS['Studio PC'])
        await says(1, { state: 'live', title: 'PowerShell' })
        await says(0, { state: 'live', title: 'render.sh --all' })
        expect(tabs()).toEqual(['render', 'PowerShell*'])
    })

    it('ends the terminal of a tab that is closed, and all of them with the window', async () => {
        await open('render')
        await open('Workspace machine')
        await press('Close Workspace machine')
        expect(screens).toHaveLength(1)
        await press('Close')
        await gone()
        expect(screens).toHaveLength(0)
        expect(useBrowserWindowsStore.getState().hosted.terminals).toBeNull()
    })

    it('leaves Escape to a shell that runs, and closes on it over a job', async () => {
        await open('Workspace machine')
        await says(0, { state: 'live', title: 'bash' })
        await escape()
        expect(frame()).not.toBeNull()
        await press('Close')
        await gone()
        await open('render')
        await says(0, { state: 'live', title: 'render' })
        await escape()
        await gone()
    })

    it('says why a terminal stopped and opens it again, except where it would be refused again', async () => {
        await open('Studio PC')
        const notice = () => document.querySelector('[role="status"]')
        await says(0, { state: 'dropped' })
        expect(notice()?.textContent).toBe('Connection lostReconnect')
        vi.mocked(screens[0].focus).mockClear()
        await act(async () => notice()!.querySelector('button')!.click())
        expect(screens[0].reconnect).toHaveBeenCalledOnce()
        expect(screens[0].focus).toHaveBeenCalledOnce()
        await says(0, { state: 'over', reason: 'switched_off', exitCode: null })
        expect(notice()?.textContent).toContain('Terminal is off on this computer')
        await says(0, { state: 'over', reason: 'forbidden', exitCode: null })
        expect(notice()?.querySelector('button')).toBeNull()
    })

    it('says nothing more of a job that ended', async () => {
        await open('render')
        await says(0, { state: 'over', reason: 'ended', exitCode: 0 })
        expect(document.querySelector('[role="status"]')).toBeNull()
        expect(document.querySelector('[role="tab"] .bg-success')).not.toBeNull()
    })

    it('leaves nothing running once the person signs in to another account', async () => {
        await open('Workspace machine')
        await act(async () => useForemanStore.setState(state => ({ accountSwitches: state.accountSwitches + 1 })))
        await gone()
        expect(screens).toHaveLength(0)
    })
})
