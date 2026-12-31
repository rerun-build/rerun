'use client'

import { CoinsIcon, ShieldAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'

import { CAPABILITY_WEIGHTS, type WeightyCapability } from './capability-themes'

const ICONS = { paid: CoinsIcon, risky: ShieldAlertIcon } as const

// What the capability can do, in place of what it is for. In colour only while it is on.
export function Consequence({ id, on }: { id: WeightyCapability; on: boolean }) {
    const t = useTranslations('agent.agentPanelTools.consequences')
    const Glyph = ICONS[CAPABILITY_WEIGHTS[id]]
    return (
        <span className={cn('flex items-center gap-1 text-xs transition-colors duration-(--motion-fast) ease-standard', on ? 'text-warning' : 'text-muted-foreground')}>
            <Glyph className="size-3 shrink-0" />
            {t(id)}
        </span>
    )
}
