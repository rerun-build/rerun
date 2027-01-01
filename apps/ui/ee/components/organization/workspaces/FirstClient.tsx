'use client'

import { TRIAL_DAYS } from '@rerun/contracts'
import { InfoHint } from '@rerun/ui/forms'
import { PANEL_CARD } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { FirstClientLink } from '../credit/CreditTasks'
import type { WriteGuard } from '../frame/WriteGuard'
import { TaskCard } from '../page/ConsolePage'
import { SquareLogo } from '../SquareLogo'

// The first client, described before its organization paid: it is created with the plan.
type WaitingClient = { name: string; iconUrl: string | null; trialRefused: boolean }

export type FirstClientState = {
    planNotStarted: boolean
    waiting: WaitingClient | null
}

type FirstClientProps = FirstClientState & { held: WriteGuard; creating: boolean; onCreateWaiting: () => void }

export function FirstClient({ planNotStarted, waiting, held, creating, onCreateWaiting }: FirstClientProps) {
    const t = useTranslations('organization.workspaces')
    if (waiting) {
        const { name } = waiting
        const step = !planNotStarted ? 'retry' : waiting.trialRefused ? 'payment' : 'card'
        return (
            <Task title={t(`waiting.${step}.title`, { name })} line={t(`waiting.${step}.line`, { days: TRIAL_DAYS })} ghost={<GhostClient waiting={waiting} />}>
                {step === 'retry' ? (
                    <Button loading={creating} onClick={held.guard(onCreateWaiting)} className="self-start">
                        {t('waiting.retry.action', { name })}
                    </Button>
                ) : (
                    <FirstClientLink held={held}>{t(`waiting.${step}.action`)}</FirstClientLink>
                )}
            </Task>
        )
    }
    return (
        <Task title={t('first.title')} line={planNotStarted ? t('first.lineTrial', { days: TRIAL_DAYS }) : t('first.line')} ghost={<GhostClient waiting={null} />}>
            <FirstClientLink held={held}>
                <PlusIcon />
                {t(planNotStarted ? 'first.actionTrial' : 'first.action')}
            </FirstClientLink>
            {planNotStarted && <p className="text-xs text-muted-foreground">{t('first.note', { days: TRIAL_DAYS })}</p>}
        </Task>
    )
}

function Task({ title, line, ghost, children }: { title: string; line: string; ghost: ReactNode; children: ReactNode }) {
    const t = useTranslations('organization.workspaces')
    return (
        <TaskCard title={title} info={<InfoHint about={t('title')}>{t('info')}</InfoHint>} line={line} side={ghost} sideClassName="h-auto items-center justify-center py-8 sm:h-auto">
            <div className="flex flex-col items-start gap-3">{children}</div>
        </TaskCard>
    )
}

function GhostClient({ waiting }: { waiting: WaitingClient | null }) {
    const t = useTranslations('organization.workspaces.first')
    return (
        <div aria-hidden className={cn(PANEL_CARD, 'w-full max-w-64 overflow-hidden')}>
            <div className="h-28 bg-muted/60" />
            <div className="flex items-center gap-3 p-3">
                {waiting ? <SquareLogo name={waiting.name} iconUrl={waiting.iconUrl} /> : <span className="size-9 shrink-0 rounded-lg border border-dashed border-foreground/20" />}
                <span className="min-w-0 space-y-1">
                    <span className="block truncate text-sm font-medium">{waiting?.name ?? t('ghost')}</span>
                    <span className="block text-xs text-pretty text-muted-foreground">{t('ghostLine')}</span>
                </span>
            </div>
        </div>
    )
}
