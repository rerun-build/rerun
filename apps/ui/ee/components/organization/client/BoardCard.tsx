'use client'

import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { cn } from '@/lib/utils'

import { DISK_CRITICAL, isQuiet } from '../console-alerts'
import { WHITE_CARD } from '../page/ConsolePage'
import { ClientBoard, Dot } from '../parts'
import { SquareLogo } from '../SquareLogo'
import type { ConsoleMachine, ConsoleWorkspace } from '../types'

const MACHINE_TONES: Record<ConsoleMachine['state'], 'red' | 'amber' | 'green' | 'neutral'> = { running: 'green', error: 'red', none: 'neutral', archived: 'neutral', archiving: 'amber', restoring: 'amber', stopped: 'neutral' }

// Asleep while the client is paused or put away.
export function Board({ workspace, className }: { workspace: ConsoleWorkspace; className?: string }) {
    const asleep = isQuiet(workspace) || workspace.status === 'outOfCredit' || workspace.machine === 'error'
    if (workspace.coworkerCount === 0)
        return (
            <span className={cn('flex size-full items-center justify-center', className)}>
                <SquareLogo name={workspace.name} iconUrl={workspace.iconUrl} className="size-20 rounded-3xl opacity-40 grayscale" />
            </span>
        )
    return <ClientBoard workspace={workspace} maxZoom={1.3} className={cn('size-full', asleep && 'opacity-50 grayscale', className)} />
}

export function BoardCard({ workspace, machine }: { workspace: ConsoleWorkspace; machine: ConsoleMachine }) {
    const t = useTranslations('organization.client.board')
    return (
        <motion.section {...MOTION.rise} className={cn(WHITE_CARD, 'overflow-hidden')}>
            <div className="h-64 border-b border-border bg-muted/40 sm:h-80">
                <Board workspace={workspace} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <span className="font-medium tabular-nums">{t('coworkers', { count: workspace.coworkerCount })}</span>
                <MachineLine machine={machine} />
            </div>
        </motion.section>
    )
}

function MachineLine({ machine: { state, disk } }: { machine: ConsoleMachine }) {
    const t = useTranslations('organization.client.board')
    const percent = disk ? Math.round((disk.usedMb / disk.totalMb) * 100) : null
    const critical = state === 'error' || (percent !== null && percent >= DISK_CRITICAL)
    return (
        <span className={cn('flex min-w-0 items-center gap-2 text-muted-foreground tabular-nums', critical && 'text-destructive')}>
            <Dot tone={MACHINE_TONES[state]} />
            <span className="truncate">{percent === null ? t('machine', { state }) : t('machineDisk', { state, percent })}</span>
        </span>
    )
}
