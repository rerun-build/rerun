'use client'

import * as React from 'react'
import { Switch as SwitchPrimitive } from 'radix-ui'

import { cn } from '../cn'

// The track wears the Badge: the neutral chip when off, the green one when on, the two layers
// cross-fading. The thumb's colours live in `.switch-chip-thumb` (styles.css), read off the chip.
const CHIP_LAYER = 'absolute inset-0 rounded-full bg-[var(--badge-soft)] shadow-(--badge-relief) transition-opacity ease-standard duration-(--motion-fast)'

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
    return (
        <SwitchPrimitive.Root data-slot="switch" className={cn('group/switch peer badge-beam badge-beam--green relative inline-flex h-[22px] w-10 shrink-0 cursor-pointer items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50', className)} {...props}>
            <span aria-hidden className={cn(CHIP_LAYER, 'badge-beam badge-beam--neutral group-data-[state=checked]/switch:opacity-0')}>
                <span className="border-beam badge-fade-ring" />
            </span>
            <span aria-hidden className={cn(CHIP_LAYER, 'opacity-0 group-data-[state=checked]/switch:opacity-100')}>
                <span className="border-beam badge-fade-ring" />
            </span>
            <SwitchPrimitive.Thumb className="switch-chip-thumb pointer-events-none relative block size-4 rounded-full transition-[translate,background-color] ease-standard duration-(--motion-fast) data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-[3px] rtl:data-[state=checked]:-translate-x-5 rtl:data-[state=unchecked]:-translate-x-[3px]" />
        </SwitchPrimitive.Root>
    )
}

export { Switch }
