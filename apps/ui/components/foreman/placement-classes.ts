import type { CSSProperties } from 'react'

import type { ForemanCorner, ForemanPlacement } from '@/lib/foreman-layout'

/**
 * The corners of the floating window, read in the page's direction (in Arabic, "left" is on the right),
 * at the same distance from the visible edge as the board furniture (1rem in the card, itself inset by
 * --board-inset). Spelled out for Tailwind, and as classes rather than measured pixels: the server
 * renders the window already in its corner.
 */
export const FLOAT_CORNER_CLASSES: Record<ForemanCorner, string> = {
    'top-left': 'md:top-[calc(var(--chrome-top)+var(--board-inset,0px))] md:start-[calc(1rem+var(--board-inset,0px))] md:origin-top-left md:rtl:origin-top-right',
    'top-right': 'md:top-[calc(var(--chrome-top)+var(--board-inset,0px))] md:end-[calc(1rem+var(--board-inset,0px))] md:origin-top-right md:rtl:origin-top-left',
    'bottom-left': 'md:bottom-[calc(1rem+var(--board-inset,0px)+var(--chrome-bottom-inset))] md:start-[calc(1rem+var(--board-inset,0px))] md:origin-bottom-left md:rtl:origin-bottom-right',
    'bottom-right': 'md:bottom-[calc(1rem+var(--board-inset,0px)+var(--chrome-bottom-inset))] md:end-[calc(1rem+var(--board-inset,0px))] md:origin-bottom-right md:rtl:origin-bottom-left',
}

/** The dragged size, bounded by the screen in CSS: a shrunken window has nothing to recompute. */
export const FLOAT_SIZE_CLASSES =
    'md:w-(--foreman-float-w) md:h-(--foreman-float-h) md:max-w-[calc(100vw-2rem-2*var(--board-inset,0px))] md:max-h-[calc(100dvh-var(--chrome-top)-1rem-var(--chrome-bottom-inset)-2*var(--board-inset,0px))]'

export function floatSizeStyle(placement: ForemanPlacement): CSSProperties {
    return { '--foreman-float-w': `${placement.width}px`, '--foreman-float-h': `${placement.height}px` } as CSSProperties
}
