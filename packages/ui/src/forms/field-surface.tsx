'use client'

import * as React from 'react'

import { cn } from '../cn'

// `self` is a control that takes the focus itself (input, textarea), `within` a frame around one
// (input group, phone number), `trigger` a button that opens a list (select, combobox) or a box that
// is ticked (checkbox), `slot` a box of a one-time code, focused while the code's caret sits in it.
type FieldFocus = 'self' | 'within' | 'trigger' | 'slot'

// The fill is a gradient whose two stops start equal: the hover moves the top one, so the light
// comes in from above, the way a row of a panel list lights up (PANEL_ROW_HOVER). A light top edge
// and a soft drop raise it like the chips. The focus lifts
// the field to --field-raised, the colour of the list it opens.
const REST = 'border border-transparent shadow-[inset_0_1px_0_0_rgb(255_255_255/0.8),0_1px_2px_-1px_rgb(0_0_0/0.14)] dark:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.08),0_1px_3px_-1px_rgb(0_0_0/0.55)] bg-linear-to-b from-(--field-rest) to-(--field-rest)'

// A disabled field does not light up. `:read-only` holds for every element that takes no text
// (a button, a div), so only a control typed into checks it.
const HOVER = 'hover:not-disabled:not-focus-within:not-aria-expanded:not-data-[active=true]:from-(--field-rest-hover)'
const HOVER_TYPED = 'hover:not-disabled:not-read-only:not-focus-within:from-(--field-rest-hover)'

const FOCUS: Record<FieldFocus, string> = {
    self: 'focus-visible:border-border focus-visible:from-(--field-raised) focus-visible:to-(--field-raised) focus-visible:ring-3 focus-visible:ring-foreground/6 dark:focus-visible:border-input',
    within: 'focus-within:border-border focus-within:from-(--field-raised) focus-within:to-(--field-raised) focus-within:ring-3 focus-within:ring-foreground/6 dark:focus-within:border-input',
    trigger: 'focus-visible:border-border focus-visible:from-(--field-raised) focus-visible:to-(--field-raised) focus-visible:ring-3 focus-visible:ring-foreground/6 aria-expanded:border-border aria-expanded:from-(--field-raised) aria-expanded:to-(--field-raised) aria-expanded:ring-3 aria-expanded:ring-foreground/6 dark:focus-visible:border-input dark:aria-expanded:border-input',
    slot: 'data-[active=true]:border-border data-[active=true]:from-(--field-raised) data-[active=true]:to-(--field-raised) data-[active=true]:ring-3 data-[active=true]:ring-foreground/6 dark:data-[active=true]:border-input',
}

// Important, so neither the hover nor the focus ever hides that a field is wrong.
const INVALID = 'aria-invalid:border-destructive! aria-invalid:focus-visible:ring-3! aria-invalid:focus-visible:ring-destructive/15!'
const INVALID_WITHIN = 'has-[[aria-invalid=true]]:border-destructive! has-[[aria-invalid=true]]:focus-within:ring-3! has-[[aria-invalid=true]]:focus-within:ring-destructive/15!'

const READ_ONLY = 'read-only:not-disabled:border-dashed read-only:not-disabled:border-border read-only:not-disabled:from-transparent read-only:not-disabled:to-transparent read-only:not-disabled:focus-visible:ring-0'

// The list a field opens (select, combobox, multi-select, phone country, colour): a card, the tick
// or the box of the chosen option on the left (`ps-8` leaves its room), a filled search on top.
type FieldListLook = {
    content: string
    sideOffset: number
    search: string
    item: string
    label: string
    separator: string
    // For a list of plain buttons, whose highlight does not follow the pointer on its own.
    itemHover: string
}

const FIELD_LIST: FieldListLook = {
    content: 'rounded-xl bg-popover p-1.5 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none',
    sideOffset: 8,
    search: 'mb-1.5 flex h-8 items-center gap-2 rounded-lg bg-foreground/5 px-2.5 text-muted-foreground shadow-[inset_0_1px_0_0_rgb(255_255_255/0.5)] dark:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.05)]',
    item: 'relative flex w-full cursor-default items-center text-start text-sm outline-none select-none transition-colors ease-standard duration-(--motion-fast) data-disabled:pointer-events-none data-disabled:opacity-50 data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 min-h-9 gap-2.5 rounded-lg px-2 py-1.5 text-foreground/80 data-highlighted:bg-foreground/6 data-highlighted:text-foreground data-[selected=true]:bg-foreground/6 data-[selected=true]:text-foreground aria-selected:bg-foreground/6 aria-selected:text-foreground data-[state=checked]:text-foreground data-[checked=true]:text-foreground',
    label: 'px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground',
    separator: '-mx-1.5 my-1.5 h-px bg-foreground/8',
    itemHover: 'hover:bg-foreground/6 hover:text-foreground',
}

export function useFieldList() {
    return FIELD_LIST
}

type FieldSize = 'sm' | 'default'

export const FIELD_HEIGHT: Record<FieldSize, string> = { sm: 'h-8', default: 'h-9' }

// A control inside a frame that already draws the surface (an input group) draws none of its own.
const FieldFrameContext = React.createContext(false)

export function FieldFrame({ children }: { children: React.ReactNode }) {
    return <FieldFrameContext.Provider value>{children}</FieldFrameContext.Provider>
}

// One look for every field of the kit: the frame, its hover, focus, error, read-only and
// disabled states. Height and padding stay with each control.
export function useFieldSurface(focus: FieldFocus) {
    const framed = React.useContext(FieldFrameContext)
    if (framed) return 'outline-none disabled:cursor-not-allowed'
    return cn(
        'rounded-lg outline-none transition-[color,background-color,border-color,box-shadow,--tw-gradient-from,--tw-gradient-to] ease-standard duration-(--motion-fast) disabled:cursor-not-allowed disabled:opacity-50',
        REST,
        focus === 'self' ? HOVER_TYPED : HOVER,
        FOCUS[focus],
        focus === 'within' ? INVALID_WITHIN : INVALID,
        focus === 'self' && READ_ONLY,
    )
}
