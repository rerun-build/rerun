// @vitest-environment happy-dom
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// RER-1389: while a reply was being written, the chat glided to the bottom with a spring that wrote and
// read `scrollTop` on every frame. Each read forces a layout of the whole conversation, so a long chat
// held the main thread for the whole reply and the keys typed meanwhile waited.

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const { Conversation, ConversationContent } = await import('./conversation')
type Handle = import('./conversation').ConversationHandle

const VIEWPORT = 500
const GROWTHS = 10
// A streamed update lands every 80 ms (`experimental_throttle` of the engine conversation): five frames
// go by between two of them, so following frame by frame writes several times per update.
const UPDATE_EVERY_MS = 80

let root: Root | null = null
let resized: ((height: number) => void) | null = null
// The scroller is observed too (the width of its scrollbar gutter): only the content's growth is replayed.
const observed = new Map<Element, (height: number) => void>()

class FakeResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
        observed.set(target, height => this.callback([{ contentRect: { height } } as ResizeObserverEntry], this as unknown as ResizeObserver))
    }
    unobserve() {}
    disconnect() {}
}

// A scroller whose height and position the test owns, counting every write of `scrollTop`.
function fakeScroller(scroller: HTMLElement, content: { height: number }) {
    const box = { top: 0, writes: 0 }
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => VIEWPORT })
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => content.height })
    Object.defineProperty(scroller, 'scrollTop', {
        configurable: true,
        get: () => box.top,
        set: (value: number) => {
            box.writes++
            box.top = Math.max(0, Math.min(value, content.height - VIEWPORT))
        },
    })
    return box
}

async function mount() {
    const handle = createRef<Handle>()
    const host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () =>
        root!.render(
            <Conversation contextRef={handle}>
                <ConversationContent>messages</ConversationContent>
            </Conversation>,
        ),
    )
    const scroller = handle.current!.scrollRef.current as HTMLElement
    resized = observed.get(handle.current!.contentRef.current as Element)!
    const content = { height: 2000 }
    const box = fakeScroller(scroller, content)
    await act(async () => resized!(content.height))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    return { handle, content, box }
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] })
})

afterEach(() => {
    act(() => root?.unmount())
    root = null
    resized = null
    observed.clear()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
})

describe('Conversation follows a reply being written', () => {
    it('writes the scroll position once per update, not on every frame', async () => {
        const { content, box } = await mount()
        box.writes = 0

        for (let growth = 0; growth < GROWTHS; growth++) {
            content.height += 40
            await act(async () => resized!(content.height))
            await act(async () => { await vi.advanceTimersByTimeAsync(UPDATE_EVERY_MS) })
        }
        const writesWhileGrowing = box.writes
        await act(async () => { await vi.advanceTimersByTimeAsync(2000) })

        expect(writesWhileGrowing).toBeLessThan(2 * GROWTHS)
        expect(box.writes).toBe(writesWhileGrowing)
        expect(box.top).toBeGreaterThan(content.height - VIEWPORT - 2)
    })

    it('still glides back to the bottom when asked to', async () => {
        const { handle, content, box } = await mount()
        box.top = 0
        box.writes = 0

        await act(async () => void handle.current!.scrollToBottom())
        await act(async () => { await vi.advanceTimersByTimeAsync(3000) })

        expect(box.writes).toBeGreaterThan(3)
        expect(box.top).toBeGreaterThan(content.height - VIEWPORT - 2)
    })
})
