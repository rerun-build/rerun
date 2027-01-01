'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { Button } from '@/components/ui/button'
import { CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'
import { cn } from '@/lib/utils'

// A snippet next to the one button that matters for it. The value scrolls sideways rather than
// wrapping: these are single-line commands, and a wrapped command reads like a paragraph. The
// min-w-0 is what keeps a long command from widening the dialog it sits in.
export function CopyLine({ value, label, onCopied, className }: { value: string; label: string; onCopied?: () => void; className?: string }) {
    const { copied, copy } = useCopy()

    return (
        <div className={cn('flex min-w-0 items-center gap-1.5', className)}>
            <code className="no-scrollbar block h-8 min-w-0 flex-1 overflow-x-auto rounded-md border border-input bg-muted/40 px-3 font-mono text-xs leading-8 whitespace-nowrap">{value}</code>
            <Button size="icon-sm" variant="outline" aria-label={label} onClick={() => void copy(value).then(done => done && onCopied?.())}>
                {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-3.5" />}
            </Button>
        </div>
    )
}
