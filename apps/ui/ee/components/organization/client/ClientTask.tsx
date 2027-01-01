'use client'

import { longDate } from '@rerun/i18n/format'
import { InfoHint } from '@rerun/ui/forms'
import { clippedWhileMoving, MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { RotateCwIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import { TaskCard } from '../page/ConsolePage'
import { isBusy, type ConsoleWorkspace } from '../types'
import { GoLiveTask } from '../workspaces/GoLiveTask'
import type { ClientChange } from '../workspaces/useClientChanges'
import { Board } from './BoardCard'
import { taskOf, type ClientTaskKind } from './task'

const UNFOLD = clippedWhileMoving(MOTION.collapse)

type ClientTaskProps = {
    workspace: ConsoleWorkspace
    trialEndsAt: string | null
    host: string | null
    held: WriteGuard
    pending: ClientChange | null
    // The balance and the amount to add, drawn in the task of a client out of credits.
    credits: ReactNode
    // Why it cannot come back: every workspace of the plan is in use.
    limit?: ReactNode
    onResend: () => void
    onCopyLink: () => void
    onInvite: () => void
    onInstall?: () => void
    onRestart: () => void
    onRestore: () => void
    onSupport?: () => void
}

// The one thing this client needs from the agency, in the white card on top of its page.
export function ClientTask(props: ClientTaskProps) {
    const kind = taskOf(props.workspace)
    return (
        <AnimatePresence initial={false} mode="popLayout">
            {kind && (
                <motion.div key={kind} {...UNFOLD} id={kind === 'credit' ? 'credits' : undefined} className="scroll-mt-6">
                    <TaskOf kind={kind} {...props} />
                </motion.div>
            )}
        </AnimatePresence>
    )
}

function TaskOf({ kind, workspace, trialEndsAt, host, held, pending, credits, limit, onResend, onCopyLink, onInvite, onInstall, onRestart, onRestore, onSupport }: ClientTaskProps & { kind: ClientTaskKind }) {
    const t = useTranslations('organization')
    const locale = useLocale()
    const { name, status } = workspace
    if (kind === 'get_live') {
        const line = trialEndsAt ? t('workspaces.golive.trial', { date: longDate(trialEndsAt, locale) }) : t(status === 'provisioning' ? 'workspaces.golive.machine' : 'workspaces.golive.line')
        return <GoLiveTask workspace={workspace} line={line} host={host} held={held} pending={pending} onResend={onResend} onCopyLink={onCopyLink} onInvite={onInvite} onInstall={onInstall} />
    }
    const board = (
        <div className="flex size-full flex-col overflow-hidden rounded-xl bg-background ring-1 ring-border">
            <Board workspace={workspace} className="min-h-0 flex-1" />
        </div>
    )
    if (kind === 'credit')
        return (
            <TaskCard title={t('client.tasks.credits.title', { name })} info={<InfoHint about={t('credit.title')}>{t('client.tasks.credits.info')}</InfoHint>} line={t('client.tasks.credits.line')} side={board}>
                {credits}
            </TaskCard>
        )
    if (kind === 'machine')
        return (
            <TaskCard title={t('client.tasks.machine.title', { name })} line={t('client.tasks.machine.line')} side={board}>
                <div className="flex flex-wrap items-center gap-2">
                    <Button loading={pending === 'restart'} onClick={held.guard(onRestart)}>
                        <RotateCwIcon />
                        {t('client.tasks.machine.restart')}
                    </Button>
                    {onSupport && (
                        <Button variant="ghost" onClick={onSupport}>
                            {t('client.tasks.machine.support')}
                        </Button>
                    )}
                </div>
                {pending === 'restart' && (
                    <motion.p {...MOTION.fade} role="status" className="text-xs text-muted-foreground">
                        {t('client.tasks.machine.restarting')}
                    </motion.p>
                )}
            </TaskCard>
        )
    return (
        <TaskCard title={t('client.tasks.archived.title', { state: status, name })} line={t('client.tasks.archived.line')} side={board}>
            <div className="flex flex-col gap-3">
                <Button loading={pending === 'restore' || status === 'restoring'} disabled={isBusy(status)} onClick={held.guard(onRestore)} className="max-w-full self-start">
                    <RotateCwIcon />
                    <span className="truncate">{t('client.tasks.archived.restore', { name })}</span>
                </Button>
                <p className="text-xs text-muted-foreground">{t('client.tasks.archived.note')}</p>
                {limit}
            </div>
        </TaskCard>
    )
}
