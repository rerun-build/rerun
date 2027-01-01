// @vitest-environment happy-dom
import { act, createElement, createRef, type Ref } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DesktopViewer, type DesktopViewerHandle } from '@/components/desktop/DesktopViewer'

// A phone shows the coworker's 1280x720 screen about 375 px wide, so people pinch to enlarge it. noVNC
// sends a pinch to the machine as Ctrl+wheel: Chromium zoomed the page and kept it zoomed per site,
// and the sign-in button left the screen (RER-324). The pinch now enlarges the view on the phone.

type Gesture = { event: string; type: string }

type SentKey = { keysym: number; code: string | null; down?: boolean }

const noVnc = vi.hoisted(() => ({
    received: [] as Gesture[],
    canvas: null as HTMLCanvasElement | null,
    rfb: null as EventTarget | null,
    keysForwarded: [] as string[],
    pasted: [] as string[],
    sent: [] as SentKey[],
}))

vi.mock('@novnc/novnc/lib/rfb', () => ({
    // Listens on its canvas for the gestures its own GestureHandler dispatches there, and for the keys
    // its Keyboard sends to the machine, swallowing them (preventDefault + stopPropagation) as the real one.
    default: class FakeRfb extends EventTarget {
        constructor(target: HTMLElement) {
            super()
            const canvas = document.createElement('canvas')
            canvas.tabIndex = -1
            target.appendChild(canvas)
            noVnc.canvas = canvas
            noVnc.rfb = this
            for (const event of ['gesturestart', 'gesturemove', 'gestureend']) {
                canvas.addEventListener(event, ev => noVnc.received.push({ event, type: (ev as CustomEvent<{ type: string }>).detail.type }))
            }
            canvas.addEventListener('keydown', ev => {
                ev.preventDefault()
                ev.stopPropagation()
                noVnc.keysForwarded.push(ev.key)
            })
        }
        clipboardPasteFrom(text: string) {
            noVnc.pasted.push(text)
        }
        sendKey(keysym: number, code: string | null, down?: boolean) {
            noVnc.sent.push({ keysym, code, down })
        }
        focus() {}
        // The real one says so too when it is cut before the screen ever came.
        disconnect() {
            this.dispatchEvent(new CustomEvent('disconnect'))
        }
    },
}))

const FRAME = { left: 0, top: 0, width: 400, height: 225 }

function gesture(event: string, detail: Record<string, unknown>) {
    act(() => {
        noVnc.canvas!.dispatchEvent(new CustomEvent(event, { detail }))
    })
}

function pinch(from: number, to: number) {
    gesture('gesturestart', { type: 'pinch', clientX: 100, clientY: 50, magnitudeX: from, magnitudeY: 0 })
    gesture('gesturemove', { type: 'pinch', clientX: 100, clientY: 50, magnitudeX: to, magnitudeY: 0 })
    gesture('gestureend', { type: 'pinch', clientX: 100, clientY: 50, magnitudeX: to, magnitudeY: 0 })
}

function drag(dx: number, dy: number) {
    gesture('gesturestart', { type: 'drag', clientX: 200, clientY: 100 })
    gesture('gesturemove', { type: 'drag', clientX: 200 + dx, clientY: 100 + dy })
    gesture('gestureend', { type: 'drag', clientX: 200 + dx, clientY: 100 + dy })
}

const screenOf = () => noVnc.canvas!.parentElement!

let root: Root
let container: HTMLDivElement

async function render(viewOnly = false, ref?: Ref<DesktopViewerHandle>, onDisconnect: (reached: boolean) => void = () => {}) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root.render(createElement(DesktopViewer, { socketUrl: 'wss://hub.test/desktop', onDisconnect, viewOnly, ref })))
    await act(async () => {
        await vi.dynamicImportSettled()
    })
    noVnc.received.length = 0
    noVnc.keysForwarded.length = 0
    noVnc.pasted.length = 0
    noVnc.sent.length = 0
}

// Reports the frame's size as soon as it is observed, as a browser does once it has laid it out.
class FrameObserver {
    constructor(private readonly onResize: ResizeObserverCallback) {}
    observe(target: Element) {
        this.onResize([{ target, contentRect: { width: FRAME.width, height: FRAME.height } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    unobserve() {}
    disconnect() {}
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', FrameObserver)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...FRAME, right: FRAME.width, bottom: FRAME.height, x: 0, y: 0, toJSON: () => ({}) })
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('DesktopViewer gestures', () => {
    it('keeps a pinch from the machine and enlarges the view instead', async () => {
        await render()

        pinch(100, 200)

        expect(noVnc.received).toEqual([])
        expect(screenOf().style.width).toBe('200%')
        expect(screenOf().style.height).toBe('200%')
    })

    it('still sends taps and two-finger scrolls to the machine', async () => {
        await render()

        gesture('gesturestart', { type: 'onetap', clientX: 10, clientY: 10 })
        gesture('gesturestart', { type: 'twodrag', clientX: 10, clientY: 10, magnitudeX: 0, magnitudeY: 0 })
        gesture('gesturemove', { type: 'twodrag', clientX: 10, clientY: 10, magnitudeX: 0, magnitudeY: 120 })

        expect(noVnc.received.map(g => g.type)).toEqual(['onetap', 'twodrag', 'twodrag'])
    })

    it('moves an enlarged view with one finger, and leaves a drag to the machine at rest', async () => {
        await render()
        drag(-50, -30)
        expect(noVnc.received.map(g => g.event)).toEqual(['gesturestart', 'gesturemove', 'gestureend'])
        noVnc.received.length = 0

        pinch(100, 200)
        const before = screenOf().style.transform
        drag(-50, -30)

        expect(noVnc.received).toEqual([])
        expect(screenOf().style.transform).not.toBe(before)
    })

    it('intercepts nothing on a screen that is only watched', async () => {
        await render(true)

        pinch(100, 200)

        expect(noVnc.received.map(g => g.type)).toEqual(['pinch', 'pinch', 'pinch'])
    })
})

// During a takeover, Ctrl+V on the coworker's screen reached its Chromium as a bare keystroke: noVNC
// never reads this computer's clipboard, so the box's empty one was pasted and a password copied from a
// password manager could not get in (RER-486). The paste now carries what this computer copied.

type Modifiers = { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }

function keyEvent(type: 'keydown' | 'keyup', init: KeyboardEventInit) {
    const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init })
    act(() => {
        noVnc.canvas!.dispatchEvent(event)
    })
    return event
}

function press(key: string, modifiers: Modifiers = { ctrlKey: true }, code = `Key${key.toUpperCase()}`) {
    return keyEvent('keydown', { key, code, ...modifiers })
}

// A modifier pressed on the screen and still held: noVNC has pressed it on the machine.
const hold = (code: 'ControlLeft' | 'MetaLeft' | 'MetaRight' | 'ShiftLeft') => keyEvent('keydown', { key: code.replace(/(Left|Right)$/, ''), code })

const onApple = () => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36')

// The paste the browser fires on its own once a Ctrl+V keystroke was left to it.
function browserPaste(text: string, target: EventTarget = document.activeElement ?? document.body) {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { getData: (type: string) => (type === 'text/plain' ? text : '') } })
    act(() => {
        target.dispatchEvent(event)
    })
    return event
}

const SHIFT_INSERT = [{ keysym: 0xffe1, code: 'ShiftLeft', down: true }, { keysym: 0xff63, code: 'Insert', down: undefined }, { keysym: 0xffe1, code: 'ShiftLeft', down: false }]

// What noVNC pressed on the machine for a held Ctrl or ⌘ is let go around the Shift+Insert, then pressed again.
const SHIFT_INSERT_UNDER = (keysym: number, code: string) => [{ keysym, code, down: false }, ...SHIFT_INSERT, { keysym, code, down: true }]

describe('DesktopViewer clipboard', () => {
    // The paste reached the terminal as Ctrl+V, which bash takes as "insert the next key as it is", so
    // nothing was pasted (RER-1192). Shift+Insert pastes in the terminal, the browser and the file manager.
    it('pastes with Shift+Insert, which the terminal takes as a paste, never with Ctrl+V', async () => {
        const viewer = createRef<DesktopViewerHandle>()
        await render(false, viewer)
        noVnc.canvas!.focus()

        press('v')
        browserPaste('s3cret')
        act(() => viewer.current!.paste('s3cret'))

        expect(noVnc.pasted).toEqual(['s3cret', 's3cret'])
        expect(noVnc.sent).toEqual([...SHIFT_INSERT, ...SHIFT_INSERT])
    })

    it('pastes what this computer copied when Ctrl+V is pressed on the screen, letting go of the Ctrl held around the paste', async () => {
        await render()
        noVnc.canvas!.focus()

        hold('ControlLeft')
        const keystroke = press('v')
        const paste = browserPaste('s3cret')

        expect(noVnc.keysForwarded).toEqual(['Control'])
        expect(keystroke.defaultPrevented).toBe(false)
        expect(paste.defaultPrevented).toBe(true)
        expect(noVnc.pasted).toEqual(['s3cret'])
        expect(noVnc.sent).toEqual(SHIFT_INSERT_UNDER(0xffe3, 'ControlLeft'))
    })

    it('presses no Ctrl again once the Ctrl held on the screen was released', async () => {
        await render()
        noVnc.canvas!.focus()

        hold('ControlLeft')
        keyEvent('keyup', { key: 'Control', code: 'ControlLeft' })
        press('v')
        browserPaste('s3cret')

        expect(noVnc.sent).toEqual(SHIFT_INSERT)
    })

    it('puts back a Shift held for Ctrl+Shift+V once the paste is done', async () => {
        await render()
        noVnc.canvas!.focus()

        hold('ControlLeft')
        hold('ShiftLeft')
        press('V', { ctrlKey: true, shiftKey: true }, 'KeyV')
        browserPaste('s3cret')

        expect(noVnc.pasted).toEqual(['s3cret'])
        expect(noVnc.sent).toEqual([
            { keysym: 0xffe3, code: 'ControlLeft', down: false },
            { keysym: 0xffe1, code: 'ShiftLeft', down: false },
            ...SHIFT_INSERT,
            { keysym: 0xffe3, code: 'ControlLeft', down: true },
            { keysym: 0xffe1, code: 'ShiftLeft', down: true },
        ])
    })

    it('pastes with Cmd+V on a Mac, letting go of the Cmd noVNC holds on the machine', async () => {
        onApple()
        await render()
        noVnc.canvas!.focus()

        hold('MetaLeft')
        press('v', { metaKey: true })
        browserPaste('s3cret')

        expect(noVnc.keysForwarded).toEqual(['Meta'])
        expect(noVnc.pasted).toEqual(['s3cret'])
        expect(noVnc.sent).toEqual(SHIFT_INSERT_UNDER(0xffe9, 'MetaLeft'))
    })

    it('does the same with the right Cmd, which noVNC sends as Super', async () => {
        onApple()
        await render()
        noVnc.canvas!.focus()

        hold('MetaRight')
        press('v', { metaKey: true })
        browserPaste('s3cret')

        expect(noVnc.sent).toEqual(SHIFT_INSERT_UNDER(0xffeb, 'MetaRight'))
    })

    it('leaves Ctrl+V to the machine on a Mac, where the browser fires no paste for it', async () => {
        onApple()
        await render()
        noVnc.canvas!.focus()

        press('v')

        expect(noVnc.keysForwarded).toEqual(['v'])
    })

    it('leaves Cmd+V to the machine away from a Mac', async () => {
        await render()
        noVnc.canvas!.focus()

        press('v', { metaKey: true })

        expect(noVnc.keysForwarded).toEqual(['v'])
    })

    it('knows the V key on a layout whose letter is not a v', async () => {
        await render()
        noVnc.canvas!.focus()

        press('м', { ctrlKey: true }, 'KeyV')
        press('q', { ctrlKey: true }, 'KeyV')
        browserPaste('s3cret')

        expect(noVnc.keysForwarded).toEqual(['q'])
        expect(noVnc.pasted).toEqual(['s3cret'])
    })

    it('sends the whole Shift+Insert for the Paste button, whatever is held', async () => {
        const viewer = createRef<DesktopViewerHandle>()
        await render(false, viewer)
        noVnc.canvas!.focus()

        hold('ControlLeft')
        act(() => viewer.current!.paste('s3cret'))

        expect(noVnc.pasted).toEqual(['s3cret'])
        expect(noVnc.sent).toEqual(SHIFT_INSERT)
    })

    it('still sends every other key, Ctrl shortcuts included, to the machine', async () => {
        await render()
        noVnc.canvas!.focus()

        press('a')
        press('v', {})

        expect(noVnc.keysForwarded).toEqual(['a', 'v'])
    })

    it('leaves a paste made outside the screen where it was made', async () => {
        await render()
        const composer = document.createElement('textarea')
        document.body.appendChild(composer)
        composer.focus()

        const paste = browserPaste('a message', composer)

        expect(paste.defaultPrevented).toBe(false)
        expect(noVnc.pasted).toEqual([])
        composer.remove()
    })

    it('intercepts neither the keystroke nor the paste on a screen that is only watched', async () => {
        await render(true)
        noVnc.canvas!.focus()

        press('v')
        browserPaste('s3cret')

        expect(noVnc.keysForwarded).toEqual(['v'])
        expect(noVnc.pasted).toEqual([])
    })

    it('puts what is copied on the screen in this computer\'s clipboard, only when driving it', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
        const copy = () =>
            act(() => {
                noVnc.rfb!.dispatchEvent(new CustomEvent('clipboard', { detail: { text: 'copied on the box' } }))
            })

        await render()
        copy()
        expect(writeText).toHaveBeenCalledWith('copied on the box')

        act(() => root.unmount())
        container.remove()
        writeText.mockClear()
        await render(true)
        copy()
        expect(writeText).not.toHaveBeenCalled()
    })
})

// A machine that took the connection and never sent the screen left "Connecting to the screen..." up
// for as long as the window stayed open, with no error and nothing to click (RER-2111).
describe('DesktopViewer on a screen that never comes', () => {
    const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
    const says = (event: 'connect' | 'disconnect') => act(() => void noVnc.rfb!.dispatchEvent(new CustomEvent(event)))

    async function open() {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const onDisconnect = vi.fn()
        await render(false, undefined, onDisconnect)
        return onDisconnect
    }

    it('gives up after 20 s and says the screen was never reached', async () => {
        const onDisconnect = await open()
        wait(19_000)
        expect(onDisconnect).not.toHaveBeenCalled()
        wait(1_000)
        expect(onDisconnect.mock.calls).toEqual([[false]])
    })

    it('leaves a screen that came alone, and tells its loss apart', async () => {
        const onDisconnect = await open()
        wait(19_000)
        says('connect')
        wait(60_000)
        expect(onDisconnect).not.toHaveBeenCalled()
        says('disconnect')
        expect(onDisconnect.mock.calls).toEqual([[true]])
    })

    it('says nothing once it was left', async () => {
        const onDisconnect = await open()
        act(() => root.render(null))
        wait(60_000)
        expect(onDisconnect).not.toHaveBeenCalled()
    })
})
