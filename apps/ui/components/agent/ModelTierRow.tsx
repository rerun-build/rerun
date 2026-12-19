import { NewModelBadge } from '@/components/agent/NewModelBadge'
import { IntelligenceLevel } from '@/components/ui/intelligence-level'
import { MarqueeText } from '@/components/ui/marquee-text'
import type { ReactNode } from 'react'

type ModelTierRowProps = {
    label: string
    description?: string
    power?: number
    isNew?: boolean
    trailing?: ReactNode
}

// The inside of a Rerun tier's row, shared by every model picker. The container (a CommandItem, a
// SelectItem) stays the picker's own, and so does the check that marks the current pick.
export function ModelTierRow({ label, description, power, isNew, trailing }: ModelTierRowProps) {
    return (
        <span className="flex min-w-0 flex-1 items-center gap-2">
            {description ? <span className="shrink-0">{label}</span> : <MarqueeText className="flex-1 text-start">{label}</MarqueeText>}
            {isNew && <NewModelBadge />}
            {description && <MarqueeText className="flex-1 text-start text-xs text-muted-foreground">{description}</MarqueeText>}
            {trailing}
            <IntelligenceLevel power={power} />
        </span>
    )
}
