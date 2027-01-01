'use client'

import { StepperBar } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'

export type StartStep = 'organization' | 'source' | 'team'

type StartStepperProps = { steps: readonly StartStep[]; step: StartStep; className?: string }

export function StartStepper({ steps, step, className }: StartStepperProps) {
    const t = useTranslations('organization.start.steps')
    return <StepperBar tone="brand" count={steps.length} current={steps.indexOf(step)} groups={steps.map(id => ({ label: t(id), count: 1 }))} className={className} />
}
