import { useCallback, useState } from 'react'

// Open or closed, whether the caller holds the state (`open`) or leaves it to the component.
export function useOpenState(open: boolean | undefined, defaultOpen: boolean | undefined, onOpenChange: ((open: boolean) => void) | undefined) {
    const [uncontrolled, setUncontrolled] = useState(defaultOpen ?? false)
    const controlled = open !== undefined
    const setOpen = useCallback(
        (next: boolean) => {
            if (!controlled) setUncontrolled(next)
            onOpenChange?.(next)
        },
        [controlled, onOpenChange],
    )
    return [controlled ? open : uncontrolled, setOpen] as const
}
