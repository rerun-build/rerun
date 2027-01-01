'use client'

import { formatClock } from '@rerun/i18n/format'
import { CoworkerFace } from '@rerun/ui/inbox'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { NotchShell } from '@/components/desktop/NotchShell'
import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { SquareIcon, XIcon } from '@/lib/icons'

type TeachNotchProps = {
    coworker: { id: string; name: string }
    seconds: number
    disabled?: boolean
    onStop: () => void
    onDiscard: () => void
}

// Takes the place of the screen's own notch for as long as the coworker watches.
export function TeachNotch({ coworker, seconds, disabled, onStop, onDiscard }: TeachNotchProps) {
    const t = useTranslations('desktop.teach')
    return (
        <motion.div {...MOTION.drop} className="absolute inset-x-0 top-0 z-10">
            <NotchShell>
                <span className="flex min-w-0 items-center gap-2 ps-1 pe-1.5">
                    <CoworkerFace agentId={coworker.id} size={22} alive />
                    <span className="truncate text-xs font-medium max-sm:sr-only">{t('watching', { name: coworker.name })}</span>
                </span>
                <Button size="sm" variant="destructive" disabled={disabled} onClick={onStop} aria-label={t('stop')}>
                    <SquareIcon className="size-3 fill-current" />
                    <span className="tabular-nums">{formatClock(Math.floor(seconds) * 1000)}</span>
                    {t('stop')}
                </Button>
                <TooltipLabeled label={t('discard')} side="bottom">
                    <Button aria-label={t('discard')} size="icon-sm" variant="ghost" disabled={disabled} onClick={onDiscard}>
                        <XIcon className="size-4" />
                    </Button>
                </TooltipLabeled>
            </NotchShell>
        </motion.div>
    )
}
