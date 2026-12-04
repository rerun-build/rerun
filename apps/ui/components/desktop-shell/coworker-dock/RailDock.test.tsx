// @vitest-environment happy-dom
import type { CoworkerDockCoworker } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))

const { RailDock } = await import('./RailDock')

// Ten buddies of 40px in a list that shows 200px of them: five in sight at a time.
const ROW = 40
const VIEW = 200
const IDS = Array.from({ length: 10 }, (_, index) => `agent-${index}`)
// The order the dock is given: a test may move a coworker.
let order = IDS

let container: HTMLDivElement
let root: Root
let scrollTop = 0
const scrolledTo = vi.fn()
const realRect = Element.prototype.getBoundingClientRect
const realScrollBy = Element.prototype.scrollBy

const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: ROW, width: ROW, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

function coworkers(waiting: Record<number, number>): CoworkerDockCoworker[] {
    return order.map(id => {
        const pending = waiting[IDS.indexOf(id)] ?? 0
        return { id, name: id, mood: pending ? 'waiting' : 'idle', pending }
    })
}

async function render(waiting: Record<number, number>) {
    await act(async () =>
        root.render(<RailDock coworkers={coworkers(waiting)} edge="right" collapsed={false} onOpen={() => {}} onMenu={() => {}} onReorder={() => {}} onCreate={() => {}} onToggleCollapsed={() => {}} onGrab={() => {}} />)
    )
}

async function scrollTo(top: number) {
    scrollTop = top
    const scroller = container.querySelector('[data-coworker]')?.closest('.overflow-y-auto')
    await act(async () => scroller?.dispatchEvent(new Event('scroll')))
}

const marker = (side: 'Above' | 'Below') => container.querySelector<HTMLButtonElement>(`button[aria-label="waiting${side}"]`)

// happy-dom rejects the animation a marker leaves on when it goes away.
MotionGlobalConfig.skipAnimations = true

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    scrollTop = 0
    order = IDS
    scrolledTo.mockClear()
    // A browser's observer reports once as soon as it observes; happy-dom's never does.
    vi.stubGlobal(
        'ResizeObserver',
        class {
            constructor(private readonly report: () => void) {}
            observe() {
                this.report()
            }
            disconnect() {}
        }
    )
    Element.prototype.getBoundingClientRect = function (this: Element) {
        const id = this.getAttribute('data-coworker')
        return id ? rect(order.indexOf(id) * ROW - scrollTop, ROW) : rect(0, VIEW)
    }
    Element.prototype.scrollBy = function (this: Element, options?: number | ScrollToOptions) {
        scrolledTo(options)
    } as Element['scrollBy']
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
    Element.prototype.getBoundingClientRect = realRect
    Element.prototype.scrollBy = realScrollBy
})

describe('RailDock', () => {
    it('keeps the order it is given, whoever waits', async () => {
        await render({ 7: 2, 1: 1 })
        expect([...container.querySelectorAll('[data-coworker]')].map(buddy => buddy.getAttribute('data-coworker'))).toEqual(IDS)
    })

    it('counts on the bottom edge the coworkers that wait below the visible part', async () => {
        await render({ 7: 2, 9: 1 })
        expect(marker('Below')?.textContent).toBe('2')
        expect(marker('Above')).toBeNull()
    })

    it('scrolls the rail, and only the rail, to centre the nearest coworker that waits out of sight', async () => {
        await render({ 7: 2, 9: 1 })
        await act(async () => marker('Below')?.click())
        // agent-7 is centred on 300px, the rail on 100px.
        expect(scrolledTo).toHaveBeenCalledWith({ top: 200, behavior: 'smooth' })
    })

    it('shows a marker on each edge once the list is scrolled between them', async () => {
        await render({ 1: 1, 7: 1 })
        await scrollTo(100)
        expect(marker('Above')?.textContent).toBe('1')
        expect(marker('Below')?.textContent).toBe('1')
        await act(async () => marker('Above')?.click())
        // Scrolled by 100px, agent-1 is centred on -40px.
        expect(scrolledTo).toHaveBeenCalledWith({ top: -140, behavior: 'smooth' })
    })

    it('shows no marker when every coworker that waits is in sight', async () => {
        await render({ 2: 1 })
        expect(marker('Above')).toBeNull()
        expect(marker('Below')).toBeNull()
    })

    it('takes the marker away once the coworker out of sight is answered', async () => {
        await render({ 8: 1 })
        expect(marker('Below')).not.toBeNull()
        await render({})
        expect(marker('Below')).toBeNull()
    })

    it('takes the marker away once the coworker it counted is scrolled into sight', async () => {
        await render({ 8: 1 })
        await scrollTo(200)
        expect(marker('Below')).toBeNull()
    })

    it('measures again when the order changes, without a scroll', async () => {
        await render({ 4: 1 })
        expect(marker('Below')).toBeNull()
        order = ['agent-9', ...IDS.filter(id => id !== 'agent-9')]
        await render({ 4: 1 })
        expect(marker('Below')?.textContent).toBe('1')
    })
})
