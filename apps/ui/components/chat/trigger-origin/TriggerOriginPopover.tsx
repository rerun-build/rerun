'use client'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonRows } from '@/components/ui/skeleton'
import { SlidersHorizontalIcon } from '@/lib/icons'
import { type ComponentType, type ReactNode } from 'react'

import { OriginDeletedNotice, TriggerInstruction, TriggerStatusBadge } from './TriggerOriginParts'

// What started the run, as the engine has it now.
type RunOrigin = { name: string; enabled: boolean; instruction: string; facts: ReactNode }

type TriggerOriginPopoverProps = {
    // undefined while it loads. `error` is a read that failed, retried by `onRetry`.
    origin: RunOrigin | 'deleted' | undefined
    error: unknown
    onRetry: () => void
    // The name the divider shows, the title until the item has loaded and once it is gone.
    name: string
    icon: ComponentType<{ className?: string }>
    openLabel: string
    deleted: { title: string; description: string }
    onOpenSettings: () => void
    open?: boolean
    onOpenChange?: (open: boolean) => void
    children: ReactNode
}

// A card that opens on the webhook's or the routine's name, right where the divider sits, and reads
// in one glance. Editing is never done here: the button lands on it in the coworker's own tab.
export function TriggerOriginPopover({ origin, error, onRetry, name, icon, openLabel, deleted, onOpenSettings, open, onOpenChange, children }: TriggerOriginPopoverProps) {
    const loaded = !error && origin !== 'deleted' ? origin : undefined

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>{children}</PopoverTrigger>
            <PopoverContent align="center" sideOffset={8} collisionPadding={16} className="flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-3 p-3">
                <div className="flex items-center gap-2">
                    <Icon icon={icon} size="sm" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{loaded?.name ?? name}</span>
                    {loaded && <TriggerStatusBadge enabled={loaded.enabled} />}
                </div>
                {error ? (
                    <ReadError error={error} onRetry={onRetry} />
                ) : origin === undefined ? (
                    <SkeletonRows rows={3} />
                ) : origin === 'deleted' ? (
                    <OriginDeletedNotice title={deleted.title} description={deleted.description} />
                ) : (
                    <>
                        {origin.facts}
                        {origin.instruction.trim() && <TriggerInstruction body={origin.instruction} />}
                        <Button size="sm" variant="outline" className="w-full" onClick={onOpenSettings}>
                            <SlidersHorizontalIcon className="me-1 size-3.5" />
                            {openLabel}
                        </Button>
                    </>
                )}
            </PopoverContent>
        </Popover>
    )
}
