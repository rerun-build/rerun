'use client'

import { RotateCwIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

// A value typed during the demonstration. Pressed, it is one that changes each time the task runs.
export function ValueToken({ field, value, changes, onToggle, disabled }: { field: string; value: string; changes: boolean; onToggle: () => void; disabled?: boolean }) {
    return (
        <button
            type="button"
            aria-pressed={changes}
            aria-label={`${field}: ${value}`}
            disabled={disabled}
            onClick={onToggle}
            className={cn(
                'inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-start text-xs font-medium outline-none transition-colors ease-standard duration-(--motion-fast) focus-visible:ring-2 focus-visible:ring-ring',
                changes ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground enabled:hover:text-foreground'
            )}
        >
            {changes && <RotateCwIcon className="size-3 shrink-0" />}
            <span className="truncate">{value}</span>
        </button>
    )
}
