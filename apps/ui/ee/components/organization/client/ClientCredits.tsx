'use client'

import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { wholeCredits } from '../input'
import { WHITE_CARD } from '../page/ConsolePage'
import { Section } from '../parts'
import type { ConsoleWorkspace } from '../types'
import { showsUsage, taskOf } from './task'

type ClientCreditsProps = {
    workspace: ConsoleWorkspace
    reserveMicros: number
    trial: boolean
    // The balance and the amount to add.
    credits: ReactNode
    usage: ReactNode
}

// What it has on the left, what it spent it on beside. Out of credits, the task above holds the balance.
export function ClientCredits({ workspace, reserveMicros, trial, credits, usage }: ClientCreditsProps) {
    const t = useTranslations('organization')
    const inTask = taskOf(workspace) === 'credit'
    const spent = showsUsage(workspace)
    const locked = trial && !workspace.creditGiven && wholeCredits(reserveMicros) < 1
    const balance = locked ? <p className="text-sm text-pretty text-muted-foreground">{t('client.credits.trial')}</p> : credits
    return (
        <div id={inTask ? undefined : 'credits'} className="scroll-mt-6">
            <Section title={inTask ? t('client.usage') : t('credit.title')}>
                <div className={cn(WHITE_CARD, '@container p-5')}>
                    {inTask ? (
                        usage
                    ) : (
                        <div className={cn('grid grid-cols-[minmax(0,1fr)] items-start gap-8', spent && '@2xl:grid-cols-[17rem_minmax(0,1fr)]')}>
                            <div className={cn(!spent && 'max-w-sm')}>{balance}</div>
                            {spent && usage}
                        </div>
                    )}
                </div>
            </Section>
        </div>
    )
}
