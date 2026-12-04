'use client'

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { GlassCheck } from '@/components/ui/glass-check'
import { WaveDivider } from '@/components/ui/wave-divider'
import { MonitorIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

// The second way to reach a site the user has an account on, under the catalog app: the coworker
// opens the site on its own computer and hands the user the sign-in. "Or for free" only under an app
// that costs something (`paid`).
export function ComputerRoute({ site, paid, disabled, onPick }: { site: string; paid: boolean; disabled?: boolean; onPick: () => void }) {
    const t = useTranslations('services.suggestion.computer')
    return (
        <div className="space-y-2">
            <WaveDivider label={paid ? t('divider') : t('or')} />
            <Button size="sm" variant="outline" disabled={disabled} onClick={onPick} className="w-full min-w-0 gap-2">
                <MonitorIcon className="size-3.5 shrink-0" />
                <span className="truncate">{t('use', { site })}</span>
            </Button>
        </div>
    )
}

export function ComputerChosen({ site, className }: { site: string; className?: string }) {
    const t = useTranslations('services.suggestion.computer')
    return (
        <div className={cn('flex items-start gap-2 text-sm', className)}>
            <GlassCheck size={18} className="mt-0.5" />
            <div className="min-w-0">
                <p className="font-medium">{t('chosenTitle', { site })}</p>
                <p className="text-xs text-muted-foreground">{t('chosenHint')}</p>
            </div>
        </div>
    )
}
