'use client'

import { useTranslations } from 'next-intl'

import { cn } from '@/lib/utils'

export const START_STEPS = ['details', 'brand', 'payment'] as const
export type StartStep = (typeof START_STEPS)[number]

// The steps of the sign-up, numbered, the current one named. Below a wide screen only the current one
// keeps its name, so the header's button keeps its room in every language.
export function StartStepper({ step, trial, className }: { step: StartStep; trial: boolean; className?: string }) {
    const t = useTranslations('organization.start')
    const labels = { details: t('steps.details'), brand: t('steps.brand'), payment: trial ? t('steps.trial') : t('payment') }
    const current = START_STEPS.indexOf(step)
    return (
        <ol className={cn('flex items-center gap-2 text-sm', className)}>
            {START_STEPS.map((id, index) => (
                <li key={id} className="flex items-center gap-2">
                    {index > 0 && <span aria-hidden className={cn('h-px w-6 transition-colors', index <= current ? 'bg-foreground' : 'bg-border')} />}
                    <span aria-current={index === current ? 'step' : undefined} className={cn('flex items-center gap-2 transition-colors', index === current ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                        <span className={cn('flex size-5 items-center justify-center rounded-full text-[11px] font-medium tabular-nums transition-colors', index <= current ? 'bg-foreground text-background' : 'ring-1 ring-border')}>{index + 1}</span>
                        <span className={cn('whitespace-nowrap', index !== current && 'max-lg:hidden')}>{labels[id]}</span>
                    </span>
                </li>
            ))}
        </ol>
    )
}
