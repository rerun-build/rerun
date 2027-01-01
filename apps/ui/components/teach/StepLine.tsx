'use client'

import { hasValue, type TaughtStep } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { LockIcon } from '@/lib/icons'

// One recorded step: what was done and where, then what was typed there.
export function StepLine({ step, index, children }: { step: TaughtStep; index: number; children?: ReactNode }) {
    const t = useTranslations('desktop.teach')
    const tStep = useTranslations('tools.pageSteps')
    return (
        <li className="flex min-w-0 items-start gap-2.5 text-xs">
            <span className="flex h-5 w-4 shrink-0 items-center justify-end text-muted-foreground/70 tabular-nums">{index + 1}</span>
            <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <span className="max-w-full leading-5 break-words">
                    {(step.kind === 'open' || step.kind === 'click') && <span className="text-muted-foreground">{t(step.kind)} </span>}
                    <span className="font-medium">{step.target}</span>
                </span>
                {step.kind === 'secret' && (
                    <span className="flex items-center gap-1 text-muted-foreground">
                        <LockIcon className="size-3" />
                        {t('notKept')}
                    </span>
                )}
                {step.kind === 'check' && <span className="text-muted-foreground">{tStep(step.checked ? 'checked' : 'unchecked')}</span>}
                {hasValue(step) && (children ?? <span className="max-w-full truncate text-muted-foreground">{step.value}</span>)}
            </span>
        </li>
    )
}
