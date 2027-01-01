'use client'

import { creditsFromMicros } from '@rerun/contracts'
import { FILL, MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { CountFlow } from '@/ee/components/dialogs/billing/parts'
import { cn } from '@/lib/utils'

const SHARES = { reserve: 'bg-brand', withClients: 'bg-foreground/25' }

export function ReserveTotals({ reserveMicros, heldMicros }: { reserveMicros: number; heldMicros: number }) {
    const t = useTranslations('organization.credit')
    const totals = [
        { key: 'reserve' as const, micros: Math.max(reserveMicros, 0) },
        { key: 'withClients' as const, micros: heldMicros },
    ]
    const all = totals.reduce((sum, { micros }) => sum + micros, 0)
    return (
        <motion.section {...MOTION.rise} aria-label={t('title')} className="flex flex-col gap-4">
            <dl className="flex flex-wrap items-end gap-x-12 gap-y-4">
                {totals.map(({ key, micros }) => (
                    <div key={key} className="flex min-w-0 flex-col gap-1">
                        <dt className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <span aria-hidden className={cn('size-2 rounded-full', SHARES[key])} />
                            {t(key)}
                        </dt>
                        <dd className="text-3xl font-semibold tracking-[-0.03em] tabular-nums sm:text-4xl">
                            <CountFlow value={creditsFromMicros(micros)} />
                        </dd>
                    </div>
                ))}
            </dl>
            <span aria-hidden className="flex h-3 w-full gap-1 overflow-hidden rounded-full bg-foreground/10">
                {totals.filter(({ micros }) => micros > 0).map(({ key, micros }) => (
                    <motion.span key={key} {...FILL} animate={{ width: `${(micros / all) * 100}%` }} className={cn('block h-full min-w-1.5 shrink-0 rounded-full first:shrink', SHARES[key])} />
                ))}
            </span>
        </motion.section>
    )
}
