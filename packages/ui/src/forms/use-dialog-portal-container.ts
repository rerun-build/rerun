'use client'

import { useCallback, useState } from 'react'

// The dialog a popover's trigger sits in, passed as `container` to PopoverContent: the popover stays
// on the body (portalled into the dialog it would be cut at its edge) and takes a scroll lock of its
// own, without which the dialog's lock would stop its list from scrolling. The ref goes on any
// element next to the trigger; the container is null outside a dialog.
export function useDialogPortalContainer<T extends HTMLElement>() {
    const [container, setContainer] = useState<HTMLElement | null>(null)
    const ref = useCallback((node: T | null) => setContainer(node?.closest<HTMLElement>('[data-slot="dialog-content"]') ?? null), [])
    return [ref, container] as const
}
