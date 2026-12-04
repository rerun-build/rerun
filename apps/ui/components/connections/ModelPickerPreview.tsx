'use client'

import { ModelRowControls } from '@/components/agent/ModelSelector'
import { PlanLimitHint } from '@/components/agent/PlanLimitHint'
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { livePlanWindows } from '@/lib/engine/ai-sources'
import type { CatalogModel } from '@/lib/engine/models'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import type { BoxConnection } from '@/lib/engine/types'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

// The connection's group as the chat's model picker shows it, in the same popover frame. Nothing is
// picked here, so cmdk's own highlight is held off: a dragged row lights up through its wrapper instead.
export function ModelPickerFrame({ connection, className, children }: { connection: BoxConnection; className?: string; children: ReactNode }) {
    return (
        <div className={cn('overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md', className)}>
            <Command value="" onValueChange={() => {}}>
                <CommandList className="max-h-none">
                    <CommandGroup
                        heading={
                            <span className="flex min-w-0 items-center gap-1.5">
                                <ProviderIcon provider={connection.provider} className="size-3.5 shrink-0" />
                                <span className="truncate">{connection.name}</span>
                                <PlanLimitHint windows={livePlanWindows(connection)} provider={connection.provider} />
                            </span>
                        }
                    >
                        {children}
                    </CommandGroup>
                </CommandList>
            </Command>
        </div>
    )
}

export function PickerModelRow({ model, muted, leading, action }: { model: CatalogModel; muted?: boolean; leading?: ReactNode; action?: ReactNode }) {
    return (
        <CommandItem value={model.id} className={cn('group/model group-hover/chip:bg-muted', muted && 'text-muted-foreground')}>
            {leading}
            <span className="min-w-0 flex-1 truncate">{model.label}</span>
            {action}
            <ModelRowControls power={model.power} />
        </CommandItem>
    )
}
