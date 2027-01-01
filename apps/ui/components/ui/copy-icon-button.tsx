'use client'

import { GlassStatus } from '@rerun/ui/primitives'

import { Button } from '@/components/ui/button'
import { CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'

export function CopyIconButton({ value, label, onCopy }: { value: string; label: string; onCopy?: () => void }) {
    const { copied, copy } = useCopy()
    return (
        <Button variant="ghost" size="icon-sm" aria-label={label} className="shrink-0 text-muted-foreground" onClick={() => (copy(value), onCopy?.())}>
            {copied ? <GlassStatus size="xs" animated /> : <CopyIcon />}
        </Button>
    )
}
