'use client'

import { formatNumber } from '@rerun/i18n/format'
import { AnimatedList, AnimatedListItem, TRANSITION } from '@rerun/ui/motion'
import { Glide } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useId } from 'react'

import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { WorkappIcon } from './WorkappIcon'
import type { Workapp } from './types'

type WorkappSidebarSectionProps = {
    workapps: Workapp[]
    openSlug: string | null
    onOpen: (slug: string) => void
    onNew: () => void
}

/** The Workapps of the workspace in the left column, under the coworkers: one line each, the open one carries the list's chip. */
export function WorkappSidebarSection({ workapps, openSlug, onOpen, onNew }: WorkappSidebarSectionProps) {
    const t = useTranslations('workapps')
    const locale = useLocale()
    const selectionId = useId()
    return (
        <section aria-label={t('label')}>
            <div className="flex items-center gap-1 pt-3 pe-3 pb-1.5 ps-5">
                <h2 className="flex min-w-0 items-baseline gap-1.5 text-sm font-medium">
                    {t('label')}
                    {workapps.length > 0 && <span className="text-xs font-normal text-muted-foreground tabular-nums">{formatNumber(workapps.length, locale)}</span>}
                </h2>
                <span className="flex-1" />
                <TooltipLabeled label={t('new')}>
                    <Button variant="ghost" size="icon-sm" aria-label={t('new')} onClick={onNew}>
                        <PlusIcon className="size-4" />
                    </Button>
                </TooltipLabeled>
            </div>
            <div className="relative me-3 ps-3">
                <Glide className="bg-accent" />
                <AnimatedList as="ul" appearOnMount={false} className="space-y-0.5">
                    {workapps.map(workapp => {
                        const open = workapp.slug === openSlug
                        return (
                            <AnimatedListItem as="li" key={workapp.slug}>
                                <button
                                    type="button"
                                    data-glide-row={open ? undefined : ''}
                                    aria-current={open ? 'true' : undefined}
                                    onClick={() => onOpen(workapp.slug)}
                                    className={cn('relative isolate flex h-9 w-full items-center gap-3 rounded-lg ps-3.5 pe-2 text-start text-[15px] leading-5', open ? 'font-medium text-foreground' : 'text-muted-foreground transition-colors hover:text-foreground')}
                                >
                                    {open && <motion.span aria-hidden layoutId={selectionId} transition={TRANSITION.base} className="absolute inset-0 -z-10 rounded-lg bg-shell-selected shadow-shell-selected" />}
                                    <WorkappIcon workapp={workapp} size="sm" />
                                    <span className="min-w-0 flex-1 truncate">{workapp.name}</span>
                                </button>
                            </AnimatedListItem>
                        )
                    })}
                </AnimatedList>
            </div>
        </section>
    )
}
