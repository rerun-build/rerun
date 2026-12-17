'use client'

import { Button } from '@/components/ui/button'
import { CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'
import { cn } from '@/lib/utils'
import { GlassStatus, ScrollFade } from '@rerun/ui/primitives'

// The CopyLine of multi-line values: a config someone pastes into a file keeps its indentation, so
// it gets a block with the button in the corner rather than a row. `wrap` is for prose, a prompt,
// which reads wrapped and scrolls down inside its own bounds, the faded edge telling there is more.
// `onCopy` copies something else than what is shown (a secret shown masked), and says when it has.
type CopyBlockProps = { value: string; label: string; className?: string; wrap?: boolean; onCopy?: { copy: () => void; copied: boolean } }

export function CopyBlock({ value, label, className, wrap = false, onCopy }: CopyBlockProps) {
    const own = useCopy()
    const copied = onCopy ? onCopy.copied : own.copied
    const copy = onCopy ? onCopy.copy : () => own.copy(value)

    return (
        <div className={cn('relative min-w-0 rounded-md border border-input bg-muted/40', className)}>
            {wrap ? (
                <ScrollFade className="max-h-56">
                    <pre className="py-2.5 pe-11 ps-3 font-mono text-xs leading-5 break-words whitespace-pre-wrap">{value}</pre>
                </ScrollFade>
            ) : (
                <pre className="no-scrollbar overflow-x-auto py-2.5 pe-11 ps-3 font-mono text-xs leading-5 whitespace-pre">{value}</pre>
            )}
            <Button size="icon-sm" variant="ghost" aria-label={label} onClick={copy} className="absolute top-1.5 end-1.5">
                {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-3.5" />}
            </Button>
        </div>
    )
}
