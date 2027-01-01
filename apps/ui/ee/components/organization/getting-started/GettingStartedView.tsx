'use client'

import { TRIAL_DAYS } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { FILL, MOTION, staggerDelay } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { CONSOLE_NEW_WORKSPACE, CONSOLE_SECTIONS, consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import type { ExpertListing } from '@/ee/lib/organizations/expert-profile'
import { currentStepOf, setupStepsOf, stepsOver, type OrganizationSetup, type SetupStepId } from '@/ee/lib/organizations/setup'
import { cn } from '@/lib/utils'

import { ConsolePage } from '../page/ConsolePage'
import type { OrganizationIdentity } from '../types'
import { StepCard, type StepCopy } from './StepCard'
import { StepPicture } from './StepPicture'

// What a profile once submitted says of itself.
const EXPERT_LINE = { live: 'live', waitingPlan: 'waiting', onRequest: 'onRequest', late: 'hidden', lapsed: 'hidden', suspended: 'hidden', off: 'off', declined: 'off' } as const satisfies Partial<Record<ExpertListing, string>>

export type GettingStartedViewProps = {
    organization: OrganizationIdentity
    setup: OrganizationSetup
    // The first client starts it: false once the plan runs, or for an organization billed by hand.
    startsTrial: boolean
    trialEndsAt: string | null
    onOpen: (step: SetupStepId) => void
    // What stands under the steps while one is left.
    children?: ReactNode
}

function useStepCopy({ setup, startsTrial, trialEndsAt }: Pick<GettingStartedViewProps, 'setup' | 'startsTrial' | 'trialEndsAt'>): Record<SetupStepId, StepCopy> {
    const t = useTranslations('organization.gettingStarted.steps')
    const tExpert = useTranslations('organization.expert.step')
    const locale = useLocale()
    const { client, expert } = setup
    const { listing } = expert

    const clientCopy = (): StepCopy => {
        const title = t('client.title')
        if (client.state === 'live') return { title, line: trialEndsAt ? t('client.liveTrial', { name: client.name, date: longDate(trialEndsAt, locale) }) : t('client.live', { name: client.name }), cta: '', href: consoleWorkspacePath(client.workspaceId) }
        const href = CONSOLE_NEW_WORKSPACE
        if (client.state === 'waiting') return startsTrial ? { title, line: t('client.resume', { name: client.name }), cta: t('client.addCard'), href, tag: t('client.waitingForCard') } : { title, line: t('client.unmade', { name: client.name }), cta: t('client.retry'), href }
        return startsTrial ? { title, line: t('client.line', { days: TRIAL_DAYS }), cta: t('client.cta'), href } : { title, line: t('client.lineStarted'), cta: t('client.ctaStarted'), href }
    }
    return {
        brand: { title: t('brand.title'), line: t('brand.line'), cta: t('brand.cta'), href: CONSOLE_SECTIONS.brand! },
        domain: { title: t('domain.title'), line: t('domain.line'), cta: t('domain.cta'), href: CONSOLE_SECTIONS.domains! },
        client: clientCopy(),
        expert: { title: tExpert('title'), line: listing in EXPERT_LINE ? tExpert(EXPERT_LINE[listing as keyof typeof EXPERT_LINE]) : tExpert('line'), cta: expert.started ? tExpert('resume') : tExpert('cta'), href: CONSOLE_SECTIONS.expert! },
    }
}

export function GettingStartedView({ organization, setup, startsTrial, trialEndsAt, onOpen, children }: GettingStartedViewProps) {
    const t = useTranslations('organization.gettingStarted')
    const copy = useStepCopy({ setup, startsTrial, trialEndsAt })
    const steps = setupStepsOf(setup)
    const current = currentStepOf(steps)
    const done = stepsOver(steps)
    const total = steps.length
    const allDone = done === total
    return (
        <ConsolePage title={t('title')} lead={allDone ? t('allDone') : t('lead', { count: total })}>
            <div className="-mt-4 flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium tabular-nums">{t('progress', { done, total })}</p>
                    <span aria-hidden className="flex gap-1.5">
                        {steps.map((step, index) => (
                            <span key={step.id} className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
                                <motion.span {...FILL} animate={{ width: index < done ? '100%' : '0%' }} className="block h-full rounded-full bg-success" />
                            </span>
                        ))}
                    </span>
                </div>
                <ol className={cn('grid gap-4 sm:grid-cols-2', total === 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3')}>
                    {steps.map((step, index) => (
                        <motion.li key={step.id} {...MOTION.rise} transition={{ ...MOTION.rise.transition, delay: staggerDelay(index) }} className="flex">
                            <StepCard
                                step={step}
                                number={index + 1}
                                copy={copy[step.id]}
                                picture={<StepPicture step={step.id} organization={organization} coverUrl={setup.expert.coverUrl} />}
                                current={step.id === current}
                                onOpen={() => onOpen(step.id)}
                            />
                        </motion.li>
                    ))}
                </ol>
                {!allDone && children}
            </div>
        </ConsolePage>
    )
}
