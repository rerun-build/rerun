'use client'

import { FILL, MOTION } from '@rerun/ui/motion'
import { BRAND_GAUGE_GRADIENT, Gauge } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'

import { CONSOLE_GETTING_STARTED } from '@/ee/lib/organizations/console-routes'

const FIRST_SLICE = 0.04

// Getting started, raised above the list of the rail until its last step is over.
export function StepsEntry({ selected, done, total }: { selected: boolean; done: number; total: number }) {
    const t = useTranslations('organization.gettingStarted')
    return (
        <motion.div {...MOTION.fade} className="pb-1.5">
            <Link
                href={CONSOLE_GETTING_STARTED}
                aria-current={selected ? 'page' : undefined}
                className="flex w-full flex-col gap-2.5 rounded-xl bg-background p-3 shadow-(--shadow-popover) transition-shadow duration-(--motion-fast) ease-standard hover:shadow-(--shadow-popover-raised-hover)"
            >
                <span className="flex w-full items-center gap-2.5 text-sm font-medium">
                    <Gauge ratio={Math.max(done / total, FIRST_SLICE)} gradient={BRAND_GAUGE_GRADIENT} className="size-5 shrink-0 text-brand" />
                    <span className="min-w-0 flex-1 truncate">{t('title')}</span>
                    <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{t('count', { done, total })}</span>
                </span>
                <span aria-hidden className="flex w-full gap-1">
                    {Array.from({ length: total }, (_, index) => (
                        <span key={index} className="h-1 flex-1 overflow-hidden rounded-full bg-foreground/10">
                            <motion.span {...FILL} animate={{ width: index < done ? '100%' : '0%' }} className="block h-full rounded-full bg-success" />
                        </span>
                    ))}
                </span>
            </Link>
        </motion.div>
    )
}
