'use client'

import { formatCredits } from '@rerun/contracts'
import { InfoHint } from '@rerun/ui/forms'
import { GlassStatus } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { WriteGuard } from '../frame/WriteGuard'
import { TaskCard } from '../page/ConsolePage'
import { ClientBoard } from '../parts'
import { SquareLogo } from '../SquareLogo'
import type { ConsoleWorkspace } from '../types'
import { goLiveSteps, type GoLiveStep } from './standing'
import { StatusBadge } from './StatusBadge'
import type { ClientChange } from './useClientChanges'

type GoLiveTaskProps = {
    workspace: ConsoleWorkspace
    line: string
    // The address its people open, under your brand.
    host: string | null
    held: WriteGuard
    pending: ClientChange | null
    onResend: () => void
    onCopyLink: () => void
    onInvite?: () => void
    // Absent without a template to give it.
    onInstall?: () => void
    // The way on from the list. The page of the client has its own at the top.
    action?: ReactNode
}

export function GoLiveTask({ workspace, line, host, held, pending, onResend, onCopyLink, onInvite, onInstall, action }: GoLiveTaskProps) {
    const t = useTranslations('organization.workspaces')
    const tClient = useTranslations('organization.client.menu')
    const steps = goLiveSteps(workspace)
    const current = steps.find(({ done }) => !done)?.step
    const labelOf = useStepLabel(workspace)

    const inviteActions = workspace.pendingAdmin ? (
        <span className="flex flex-wrap gap-2">
            <Button variant="outline" size="xs" loading={pending === 'resend'} onClick={held.guard(onResend)}>
                {t('menu.resend')}
            </Button>
            <Button variant="ghost" size="xs" loading={pending === 'copyLink'} onClick={held.guard(onCopyLink)}>
                {t('menu.copyLink')}
            </Button>
        </span>
    ) : (
        onInvite && (
            <Button variant="outline" size="xs" className="self-start" onClick={held.guard(onInvite)}>
                {t('golive.invite')}
            </Button>
        )
    )

    return (
        <TaskCard
            title={t('golive.title', { name: workspace.name })}
            info={<InfoHint about={t('title')}>{t('info')}</InfoHint>}
            line={line}
            side={
                <div className="flex size-full flex-col overflow-hidden rounded-xl bg-background ring-1 ring-border">
                    {workspace.coworkerCount > 0 ? (
                        <ClientBoard workspace={workspace} className="min-h-0 flex-1" />
                    ) : (
                        <span className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                            <SquareLogo name={workspace.name} iconUrl={workspace.iconUrl} className="size-16 rounded-2xl opacity-40 grayscale" />
                            <span className="text-xs text-muted-foreground">{t('line.noCoworker')}</span>
                        </span>
                    )}
                    <span className="flex items-center gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                        <StatusBadge workspace={workspace} />
                        {host && <span className="ms-auto min-w-0 truncate">{host}</span>}
                    </span>
                </div>
            }
        >
            <ol className="flex flex-col">
                {steps.map(({ step, done }, index) => (
                    <li key={step} aria-current={step === current ? 'step' : undefined} className="flex gap-3">
                        <span className="flex flex-col items-center">
                            <span className="flex size-5 items-center justify-center">{done ? <GlassStatus label={t('golive.done')} /> : <span aria-hidden className={cn('size-2 rounded-full', step === current ? 'bg-info' : 'bg-foreground/20')} />}</span>
                            {index < steps.length - 1 && <span aria-hidden className="w-px flex-1 bg-border" />}
                        </span>
                        <span className={cn('flex min-w-0 flex-1 flex-col gap-2', index < steps.length - 1 && 'pb-4')}>
                            <span className={cn('text-sm break-words', step === current ? 'font-medium' : 'text-muted-foreground')}>{labelOf(step)}</span>
                            {step === 'admin' && !done && inviteActions}
                            {step === 'coworker' && !done && onInstall && (
                                <Button variant="outline" size="xs" className="self-start" onClick={held.guard(onInstall)}>
                                    {tClient('install')}
                                </Button>
                            )}
                        </span>
                    </li>
                ))}
            </ol>
            <div className="flex flex-wrap items-center gap-3">
                {action}
                <span className="text-xs text-muted-foreground tabular-nums">{t('golive.progress', { done: steps.filter(({ done }) => done).length, total: steps.length })}</span>
            </div>
        </TaskCard>
    )
}

function useStepLabel({ coworkerCount, creditMicros, memberCount, pendingAdmin }: ConsoleWorkspace) {
    const t = useTranslations('organization.workspaces.golive')
    const locale = useLocale()
    return (step: GoLiveStep) => {
        if (step === 'created') return t('created', { count: coworkerCount })
        if (step === 'credits') return creditMicros > 0 ? t('credits', { amount: formatCredits(creditMicros, locale) }) : t('creditsMissing')
        if (step === 'coworker') return t('coworker')
        if (memberCount > 0) return t('joined')
        if (!pendingAdmin) return t('joins')
        return t(pendingAdmin.expired ? 'expired' : 'invited', { email: pendingAdmin.email })
    }
}
