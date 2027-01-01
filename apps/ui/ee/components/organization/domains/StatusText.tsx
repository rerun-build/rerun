'use client'

import { MOTION } from '@rerun/ui/motion'
import { StatusDot } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { cn } from '@/lib/utils'

import { STATUS_TONE, type SetupStatus } from './setup-domain'

// `compact`: beside a long name, a phone shows the dot alone.
export function StatusText({ status, compact = false }: { status: SetupStatus; compact?: boolean }) {
    const t = useTranslations('organization.domains.status')
    return (
        <span className="flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
            <StatusDot tone={STATUS_TONE[status]} pulse={status === 'checking'} />
            <AnimatePresence mode="wait" initial={false}>
                <motion.span key={status} {...MOTION.fade} className={cn(compact && 'max-sm:sr-only')}>
                    {t(status)}
                </motion.span>
            </AnimatePresence>
        </span>
    )
}
