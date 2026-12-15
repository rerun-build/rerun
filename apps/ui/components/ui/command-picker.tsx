'use client'

import { Command as CommandPrimitive } from 'cmdk'
import { useRef, useState } from 'react'

import { SearchIcon } from '@/lib/icons'

// A row of a checkbox picker: the checkbox leads, so cmdk's own trailing tick is hidden.
export const PICKER_ITEM = 'gap-2.5 [&>svg:last-child]:hidden'

// The compact search row of a picker popover, lighter than CommandInput.
export function PickerSearchRow({ placeholder }: { placeholder: string }) {
    return (
        <div className="flex items-center gap-2 px-2.5 pb-2">
            <SearchIcon className="size-4 shrink-0 opacity-40" />
            <CommandPrimitive.Input placeholder={placeholder} className="h-6 w-full bg-transparent text-sm outline-hidden placeholder:text-muted-foreground" />
        </div>
    )
}

// The dialog the trigger sits in, as the popover's container: inside a dialog, the popover needs a
// scroll lock of its own for its list to scroll (see useDialogPortalContainer in @rerun/ui/forms).
export function useDialogPortal<T extends HTMLElement = HTMLButtonElement>() {
    const triggerRef = useRef<T>(null)
    const [container, setContainer] = useState<HTMLElement | null>(null)
    const capture = () => setContainer(triggerRef.current?.closest<HTMLElement>('[data-slot="dialog-content"]') ?? null)
    return { triggerRef, container, capture }
}
