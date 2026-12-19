import type { Modifier } from '@dnd-kit/core'

/** A drag along one axis that never goes past the first or last item: held against the edge, a scrolling list scrolls to its end and no further. */
export function alongTheAxis(axis: 'x' | 'y'): Modifier {
    return ({ transform, draggingNodeRect, containerNodeRect }) => {
        if (axis === 'x') {
            if (!draggingNodeRect || !containerNodeRect) return { ...transform, y: 0 }
            const x = Math.min(Math.max(transform.x, containerNodeRect.left - draggingNodeRect.left), containerNodeRect.right - draggingNodeRect.right)
            return { ...transform, x, y: 0 }
        }
        if (!draggingNodeRect || !containerNodeRect) return { ...transform, x: 0 }
        const y = Math.min(Math.max(transform.y, containerNodeRect.top - draggingNodeRect.top), containerNodeRect.bottom - draggingNodeRect.bottom)
        return { ...transform, x: 0, y }
    }
}
