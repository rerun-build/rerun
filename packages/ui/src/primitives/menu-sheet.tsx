'use client'

import { AnimatePresence, motion } from 'motion/react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { createContext, useContext, useMemo, useState, type ReactElement, type ReactNode } from 'react'

import { cn } from '../cn'
import { ChevronRightIcon } from '../icons'
import { Appear, MOTION } from '../motion'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from './dropdown-menu'
import { SHEET_SCRIM, SheetPanel } from './sheet-panel'
import { useIsMobile } from './use-is-mobile'
import { useOpenState } from './use-open-state'

type Surface = { kind: 'menu' | 'sheet'; close: () => void }

const SurfaceContext = createContext<Surface>({ kind: 'menu', close: () => {} })

const SHEET_ROW = 'flex h-11 w-full cursor-default items-center gap-2.5 rounded-lg px-2 text-start text-[15px] outline-hidden transition-colors duration-(--motion-fast) ease-standard select-none focus-visible:bg-popover-hover active:bg-popover-hover disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:text-muted-foreground [&_svg:not([class*="size-"])]:size-4'

function BottomSheet({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
    const { close } = useContext(SurfaceContext)
    return (
        <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay forceMount asChild>
                <motion.div {...MOTION.fade} className={SHEET_SCRIM} />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content forceMount asChild aria-describedby={undefined}>
                <SheetPanel onClose={close} className={className}>
                    <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
                    {children}
                </SheetPanel>
            </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
    )
}

type MenuSheetProps = {
    trigger: ReactElement
    // Names the sheet for a screen reader; the menu is named by its trigger.
    title: string
    open?: boolean
    defaultOpen?: boolean
    onOpenChange?: (open: boolean) => void
    align?: 'start' | 'center' | 'end'
    sideOffset?: number
    className?: string
    sheetClassName?: string
    children: ReactNode
}

// One menu, two surfaces: a dropdown that unfolds from its trigger, and on a phone a sheet from the
// bottom edge with the same rows, a submenu unfolding in place under its row.
export function MenuSheet({ trigger, title, open, defaultOpen, onOpenChange, align = 'start', sideOffset = 6, className, sheetClassName, children }: MenuSheetProps) {
    const isMobile = useIsMobile()
    const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange)
    const surface = useMemo<Surface>(() => ({ kind: isMobile ? 'sheet' : 'menu', close: () => setOpen(false) }), [isMobile, setOpen])

    if (isMobile)
        return (
            <SurfaceContext.Provider value={surface}>
                <DialogPrimitive.Root open={isOpen} onOpenChange={setOpen}>
                    <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
                    <AnimatePresence>
                        {isOpen && (
                            <BottomSheet title={title} className={sheetClassName}>
                                {children}
                            </BottomSheet>
                        )}
                    </AnimatePresence>
                </DialogPrimitive.Root>
            </SurfaceContext.Provider>
        )

    return (
        <SurfaceContext.Provider value={surface}>
            <DropdownMenu open={isOpen} onOpenChange={setOpen}>
                <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
                <DropdownMenuContent align={align} sideOffset={sideOffset} collisionPadding={12} className={cn('w-auto min-w-56 p-1.5', className)}>
                    {children}
                </DropdownMenuContent>
            </DropdownMenu>
        </SurfaceContext.Provider>
    )
}

// A titled group of rows. `glide`: in the menu, one highlight glides between its rows.
export function MenuSheetGroup({ label, glide = false, className, children }: { label?: string; glide?: boolean; className?: string; children: ReactNode }) {
    const { kind } = useContext(SurfaceContext)
    if (kind === 'sheet')
        return (
            <div role="group" aria-label={label} className={cn('flex flex-col', className)}>
                {label && <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{label}</div>}
                {children}
            </div>
        )
    return (
        <DropdownMenuGroup glide={glide} className={className}>
            {label && <DropdownMenuLabel>{label}</DropdownMenuLabel>}
            {children}
        </DropdownMenuGroup>
    )
}

export function MenuSheetItem({ onSelect, disabled, className, children }: { onSelect?: () => void; disabled?: boolean; className?: string; children: ReactNode }) {
    const { kind, close } = useContext(SurfaceContext)
    if (kind === 'sheet')
        return (
            <button
                type="button"
                disabled={disabled}
                onClick={() => {
                    onSelect?.()
                    close()
                }}
                className={cn(SHEET_ROW, className)}
            >
                {children}
            </button>
        )
    return (
        <DropdownMenuItem disabled={disabled} onSelect={onSelect} className={cn('gap-2.5 rounded-lg px-2 py-1.5', className)}>
            {children}
        </DropdownMenuItem>
    )
}

// A submenu beside the menu; in the sheet its rows unfold under the row that opens them.
export function MenuSheetSub({ label, className, children }: { label: ReactNode; className?: string; children: ReactNode }) {
    const { kind } = useContext(SurfaceContext)
    const [open, setOpen] = useState(false)
    if (kind === 'sheet')
        return (
            <div className="flex flex-col">
                <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className={SHEET_ROW}>
                    {label}
                    <ChevronRightIcon className={cn('ms-auto transition-transform duration-(--motion-fast) ease-standard', open && 'rotate-90')} />
                </button>
                <Appear preset="collapse" show={open} initial={false}>
                    <div className="flex flex-col ps-4">{children}</div>
                </Appear>
            </div>
        )
    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2.5 rounded-lg px-2 py-1.5">{label}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent sideOffset={10} alignOffset={-6} collisionPadding={12} className={cn('min-w-52 p-1.5', className)}>
                {children}
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}

export function MenuSheetSeparator() {
    const { kind } = useContext(SurfaceContext)
    if (kind === 'sheet') return <div role="separator" className="mx-2 my-1.5 h-px bg-border" />
    return <DropdownMenuSeparator />
}
