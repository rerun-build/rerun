import { useCallback, useEffect, useState } from 'react'

import { TOUR_STEPS, type TourStep } from './tour-steps'

export type TourRun = {
    step: TourStep
    index: number
    direction: number
    next: () => void
    back: () => void
    leave: () => void
}

/** Walks the app from step to step: each one opens its screen, and puts away what it opened as the tour moves on. */
export function useTour({ onEnd, onLeave }: { onEnd: () => void; onLeave: () => void }): TourRun {
    const [{ index, direction }, setAt] = useState({ index: 0, direction: 1 })
    const step = TOUR_STEPS[index]

    useEffect(() => step.open() ?? undefined, [step])

    const next = useCallback(() => (index === TOUR_STEPS.length - 1 ? onEnd() : setAt({ index: index + 1, direction: 1 })), [index, onEnd])
    const back = useCallback(() => setAt({ index: Math.max(0, index - 1), direction: -1 }), [index])

    useEffect(() => {
        const [onward, backward] = document.documentElement.dir === 'rtl' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft']
        const press = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onLeave()
            else if (event.key === onward) next()
            else if (event.key === backward) back()
            else return
            event.stopPropagation()
            event.preventDefault()
        }
        window.addEventListener('keydown', press, true)
        return () => window.removeEventListener('keydown', press, true)
    }, [next, back, onLeave])

    return { step, index, direction, next, back, leave: onLeave }
}
