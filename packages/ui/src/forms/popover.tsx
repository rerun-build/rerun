'use client'

import * as React from 'react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { RemoveScroll } from 'react-remove-scroll'

import { cn } from '../cn'

function Popover({ ...props }: React.ComponentProps<typeof PopoverPrimitive.Root>) {
    return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({ ...props }: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
    return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
    className,
    align = 'center',
    sideOffset = 4,
    container,
    ref,
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> & {
    container?: HTMLElement | null
}) {
    const content = (
        <PopoverPrimitive.Content
            ref={container ? undefined : ref}
            data-slot="popover-content"
            align={align}
            sideOffset={sideOffset}
            className={cn(
                'z-50 flex w-72 origin-(--radix-popover-content-transform-origin) flex-col gap-2.5 rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-(--motion-fast) ease-standard data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
                className,
            )}
            {...props}
        />
    )
    // A `container` says the popover opens from a dialog. Portalled into it, the popover is cut at
    // its edge: the dialog's centring translate makes it the containing block of the fixed popper,
    // and its overflow clips it. So it stays on the body, under a scroll lock of its own: the
    // dialog's lock drops every wheel outside the dialog, the topmost lock lets this list scroll, and
    // the dialog is its shard so it still scrolls too. "Topmost" holds only while this lock and
    // Radix's come from the same copy of react-remove-scroll: its lock stack lives in the module.
    return (
        <PopoverPrimitive.Portal>
            {container ? (
                <RemoveScroll ref={ref} forwardProps allowPinchZoom removeScrollBar={false} shards={[container]}>
                    {content}
                </RemoveScroll>
            ) : (
                content
            )}
        </PopoverPrimitive.Portal>
    )
}

function PopoverAnchor({ ...props }: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
    return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

function PopoverHeader({ className, ...props }: React.ComponentProps<'div'>) {
    return <div data-slot="popover-header" className={cn('flex flex-col gap-0.5 text-sm', className)} {...props} />
}

function PopoverTitle({ className, ...props }: React.ComponentProps<'h2'>) {
    return <div data-slot="popover-title" className={cn('font-medium', className)} {...props} />
}

function PopoverDescription({ className, ...props }: React.ComponentProps<'p'>) {
    return <p data-slot="popover-description" className={cn('text-muted-foreground', className)} {...props} />
}

export { Popover, PopoverAnchor, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger }
