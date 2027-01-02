import { cascadeOffset } from '@/components/browser/floating-layer'
import type { Offset, WindowSize } from '@/components/browser/FloatingWindow'

const GAP = 12
const PAGE_SIZE: WindowSize = { width: 480, height: 640 }
// Under it, half a page no longer reads: the window covers the composer rather than shrink further.
const MIN_HEIGHT = 320
// What a chat keeps readable next to the window, else the window leaves it its lower half.
const READABLE_WIDTH = 320
const PILL_HEIGHT = 40
const CORNER = 16

// Without a size, the window takes the width it is given; without a pill, it folds where it is.
export type WindowPlace = { offset: Offset; size?: WindowSize; pill?: Offset }

// Beside the chat when the screen has the room (the board on the left of a coworker's panel), else over
// its far side, stopping above the composer: the person goes on writing either way.
// Folded, it goes to the corner the links fold in, a step from theirs, off the chats opened next.
export function placeBesideChat({ from, slot, narrow, size: page = PAGE_SIZE }: { from: HTMLElement | null; slot: number; narrow: boolean; size?: WindowSize }): WindowPlace {
    const cascade = cascadeOffset(slot, narrow)
    if (narrow) return { offset: cascade }

    const viewport = { width: window.innerWidth, height: window.innerHeight }
    const surface = from?.isConnected ? from.closest<HTMLElement>('[data-side-panel], [data-shell-surface]') : null
    const chat = surface?.getBoundingClientRect() ?? new DOMRect(0, 0, viewport.width, viewport.height)
    const footer = surface?.querySelector('[data-slot="chat-footer"]')?.getBoundingClientRect()
    const pill = { x: CORNER + cascade.x, y: viewport.height - CORNER - PILL_HEIGHT + cascade.y }
    const room = page.width + 2 * GAP
    const top = Math.max(GAP, chat.top)

    if (chat.left >= room || viewport.width - chat.right >= room) {
        const x = chat.left >= room ? chat.left - GAP - page.width : chat.right + GAP
        return { offset: { x, y: top }, size: { width: page.width, height: Math.min(page.height, viewport.height - top - GAP) }, pill }
    }
    const bottom = (footer?.top ?? viewport.height) - GAP
    const width = Math.min(page.width, chat.width - 2 * GAP)
    const free = bottom - top - GAP
    const height = Math.max(MIN_HEIGHT, Math.min(page.height, chat.width - width < READABLE_WIDTH ? free / 2 : free))
    // What the coworker wrote starts on the side the language reads from: the window takes the other one.
    const rightToLeft = getComputedStyle(surface ?? document.documentElement).direction === 'rtl'
    return { offset: { x: rightToLeft ? chat.left + GAP : chat.right - GAP - width, y: top + GAP }, size: { width, height }, pill }
}
