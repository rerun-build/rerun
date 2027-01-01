'use client'

import type { WorkspaceRegion } from '@rerun/cloud/engines'
import { TRIAL_DAYS } from '@rerun/contracts'
import { GlowButton } from '@rerun/ui/primitives'
import { StepperBar, StepTransition, useStepper } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { ArrowRightIcon, ChevronLeftIcon } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { PAGE_TITLE } from '../page/ConsolePage'
import type { WriteBlock } from '../types'
import { AiStep, ClientStep, RegionsStep, type AiStepProps } from './ClientCards'
import { invitedBy, isClientReady } from './draft'

const STEPS = ['client', 'regions', 'ai'] as const
type NewClientStep = (typeof STEPS)[number]

type NewClientWizardProps = AiStepProps & {
    // The first client of a plan not started: its last step opens the free trial.
    startsPlan: boolean
    regions: WorkspaceRegion[]
    back: { label: string; href: string }
    block: WriteBlock | null
    busy: boolean
    startsOn?: NewClientStep
    onStep?: (step: NewClientStep) => void
    onSubmit: () => void
}

export function NewClientWizard({ startsPlan, regions, back, block, busy, startsOn = 'client', onStep, onSubmit, ...ai }: NewClientWizardProps) {
    const t = useTranslations('organization.newClient')
    const { draft, onChange } = ai
    const stepper = useStepper(STEPS.length, STEPS.indexOf(startsOn))
    const scroller = useRef<HTMLDivElement>(null)
    const [checked, setChecked] = useState(false)
    const { guard } = useHeldBy(block)
    const step = STEPS[stepper.index]
    const ready = isClientReady(draft)

    const latestOnStep = useRef(onStep)
    useEffect(() => {
        latestOnStep.current = onStep
    })
    useEffect(() => {
        scroller.current?.scrollTo({ top: 0 })
        latestOnStep.current?.(step)
    }, [step])

    const next = (event: FormEvent) => {
        event.preventDefault()
        if (!ready) {
            setChecked(true)
            stepper.goTo(0)
        } else if (stepper.isLast) guard(onSubmit)(event)
        else stepper.goForward()
    }

    return (
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
            <form id="new-client" noValidate onSubmit={next} className="mx-auto flex min-h-full w-full max-w-4xl flex-col gap-5 px-4 pt-8 sm:px-8 sm:pt-12">
                <header className="flex flex-col gap-6 pb-3">
                    <Link href={back.href} className="-ms-1 flex w-fit items-center gap-0.5 rounded-md px-1 text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:text-foreground md:hidden">
                        <ChevronLeftIcon className="size-4 rtl:rotate-180" />
                        {back.label}
                    </Link>
                    <div role="group" aria-label={t('progress', { step: stepper.index + 1, total: STEPS.length, label: t(`steps.${step}.label`) })}>
                        <StepperBar count={STEPS.length} current={stepper.index} groups={STEPS.map(id => ({ label: t(`steps.${id}.label`), count: 1 }))} />
                    </div>
                    <StepTransition stepKey={step} direction={stepper.direction} variant="header">
                        <div className="space-y-3">
                            <h1 className={PAGE_TITLE}>{t(`steps.${step}.title`)}</h1>
                            <p className="text-base text-pretty text-muted-foreground">{step === 'client' && startsPlan ? t('steps.client.lineTest') : t(`steps.${step}.line`)}</p>
                        </div>
                    </StepTransition>
                </header>
                <StepTransition stepKey={step} direction={stepper.direction} className="flex flex-col gap-5">
                    {step === 'client' && <ClientStep draft={draft} checked={checked} onChange={onChange} />}
                    {step === 'regions' && <RegionsStep draft={draft} regions={regions} onChange={onChange} />}
                    {step === 'ai' && <AiStep {...ai} />}
                </StepTransition>
                <div className="flex-1" />
                <div className="sticky bottom-0 z-10 -mx-4 mt-3 border-t border-border/60 bg-background/85 px-4 py-3 backdrop-blur-md sm:-mx-8 sm:px-8">
                    <div className="flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                        {stepper.isLast && startsPlan && <p className="text-center text-xs text-muted-foreground sm:shrink-0 sm:text-start sm:text-sm sm:whitespace-nowrap">{t('nothingCharged', { days: TRIAL_DAYS })}</p>}
                        <div className="flex w-full items-center gap-2 sm:ms-auto sm:w-auto">
                            {!stepper.isFirst && (
                                <Button type="button" variant="outline" size="lg" disabled={busy} onClick={stepper.back} className="h-10 px-4">
                                    {t('previous')}
                                </Button>
                            )}
                            {stepper.isLast ? (
                                <GlowButton type="submit" size="compact" busy={busy} inactive={!ready} className="ms-auto">
                                    {startsPlan ? t('create') : invitedBy(draft).length > 0 ? t('createAndInvite') : t('createOnly')}
                                </GlowButton>
                            ) : (
                                <Button type="submit" size="lg" className="ms-auto h-10 min-w-28 px-4">
                                    {t('next')}
                                    <ArrowRightIcon data-icon="inline-end" className="rtl:rotate-180" />
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            </form>
        </div>
    )
}
