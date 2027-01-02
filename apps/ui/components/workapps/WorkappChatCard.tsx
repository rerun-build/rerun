'use client'

import { MOTION } from '@rerun/ui/motion'
import { TextShimmer } from '@rerun/ui'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { WorkappIcon } from './WorkappIcon'
import type { Workapp } from './types'

type WorkappChatCardProps = {
    workapp: Workapp
    // `building`: the coworker is still writing it, nothing to open yet.
    state: 'building' | 'ready'
    // The Workapp itself, drawn small: what the person is about to open.
    preview: ReactNode
    onOpen: () => void
}

/** A Workapp in the conversation where a coworker built it: a small window on it, and the way in. */
export function WorkappChatCard({ workapp, state, preview, onOpen }: WorkappChatCardProps) {
    const t = useTranslations('workapps')
    const ready = state === 'ready'
    return (
        <div className={cn(PANEL_CARD, 'flex w-full max-w-md flex-col overflow-hidden p-0')}>
            <div className="p-2 pb-0">
                <div className="relative aspect-[16/9] w-full overflow-hidden rounded-t-lg bg-background ring-1 ring-border/60">
                    <AnimatePresence initial={false} mode="wait">
                        {ready ? (
                            <motion.div key="preview" {...MOTION.fade} inert className="absolute inset-0">
                                {preview}
                            </motion.div>
                        ) : (
                            <motion.div key="building" {...MOTION.fade} className="absolute inset-0 flex flex-col gap-2 p-3">
                                <Skeleton className="h-4 w-1/3" />
                                <Skeleton className="h-full w-full" />
                            </motion.div>
                        )}
                    </AnimatePresence>
                    {ready && <button type="button" onClick={onOpen} aria-label={t('open')} className="absolute inset-0" />}
                </div>
            </div>
            <div className="flex items-center gap-3 p-3">
                <WorkappIcon workapp={workapp} />
                <div className="flex min-w-0 flex-1 flex-col">
                    {ready ? <span className="truncate text-sm font-medium">{workapp.name}</span> : <TextShimmer className="truncate text-sm font-medium">{t('card.building', { name: workapp.name })}</TextShimmer>}
                    <span className="truncate text-xs text-muted-foreground">{t('card.tables', { count: workapp.tables.length })}</span>
                </div>
                <Button size="sm" disabled={!ready} onClick={onOpen}>
                    {t('open')}
                </Button>
            </div>
        </div>
    )
}
