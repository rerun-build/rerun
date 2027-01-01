'use client'

import { track } from '@rerun/analytics/client'
import { ExpertAvatar, initialsFromName } from '@rerun/ui/experts'
import { MOTION } from '@rerun/ui/motion'
import { GlowButton, useScrollFade } from '@rerun/ui/primitives'
import { StepTransition, useStepDirection } from '@rerun/ui/steps'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { OnboardingPanel } from '@/components/onboarding/panels/OnboardingPanel'
import { Button } from '@/components/ui/button'
import { openOrganizationAction } from '@/ee/actions/organization-start.actions'
import { EXISTING_ACCOUNT, ORGANIZATION_SOURCES, type OrganizationKind } from '@/ee/lib/organizations/signup-answers'
import { useErrorText } from '@/hooks/useErrorText'
import { ArrowLeftIcon } from '@/lib/icons'
import { isFreshSignup } from '@/supabase/session/useReportAccountCreated'

import { attempt } from '../attempt'
import { AgencyQuote, type TrustpilotScore } from './AgencyQuote'
import { LazyAgencyShowcase } from './LazyAgencyShowcase'
import { nameProblem } from './name-problem'
import { OrganizationStep } from './OrganizationStep'
import { SourceStep, type SourceAnswer } from './SourceStep'
import { CloseLink, StartHeader } from './StartHeader'
import { StartStepper, type StartStep } from './StartStepper'
import { TeamStep } from './TeamStep'
import { useTeamStep, welcomeHref } from './useTeamStep'

// An account that was already on Rerun is not asked where it heard of it.
const NEW_ACCOUNT_STEPS = ['organization', 'source', 'team'] as const satisfies readonly StartStep[]
const KNOWN_ACCOUNT_STEPS = ['organization', 'team'] as const satisfies readonly StartStep[]

type StartViewProps = {
    initialName: string
    userId: string
    signedUpAt: string | null
    email: string | null
    closeHref: string
    otherTeam: string | null
    rating: TrustpilotScore | null
}

// An agency's own sign-up, without a card: its name and who it is, where it heard of Rerun, its team. The
// organization opens once before the team, whose invitations need it.
export function StartView({ initialName, userId, signedUpAt, email, closeHref, otherTeam, rating }: StartViewProps) {
    const t = useTranslations('organization.start')
    const errorText = useErrorText()
    const [steps] = useState<readonly StartStep[]>(() => (isFreshSignup(signedUpAt) ? NEW_ACCOUNT_STEPS : KNOWN_ACCOUNT_STEPS))
    const [step, setStep] = useState<StartStep>('organization')
    const direction = useStepDirection(steps.indexOf(step))
    const [name, setName] = useState(initialName)
    const [kind, setKind] = useState<OrganizationKind | null>(null)
    const [answer, setAnswer] = useState<SourceAnswer>({ source: null, detail: '' })
    const [pressed, setPressed] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [opening, setOpening] = useState(false)
    const openingNow = useRef(false)
    const nameField = useRef<HTMLInputElement>(null)
    const enteredAt = useRef(0)
    const team = useTeamStep({ ownEmail: email })

    useEffect(() => {
        enteredAt.current = Date.now()
        track('white_label_start_step_viewed', { step })
    }, [step])
    const secondsHere = () => Math.round((Date.now() - enteredAt.current) / 1000)

    const problem = nameProblem(name)
    const ready = step === 'team' ? team.ready : step === 'source' ? answer.source !== null : !problem && kind !== null
    const busy = opening || team.busy

    const go = (next: StartStep) => {
        setStep(next)
        setPressed(false)
        setError(null)
    }

    const open = async () => {
        if (openingNow.current || !kind) return
        openingNow.current = true
        setOpening(true)
        setError(null)
        const seconds = secondsHere()
        const { source } = answer
        const result = await attempt(() => openOrganizationAction({ name: name.trim(), kind, source, sourceDetail: answer.detail.trim() || null }))
        openingNow.current = false
        setOpening(false)
        if (!result.ok) {
            track('white_label_start_open_failed', { error_code: result.code ?? 'generic' })
            return setError(errorText(result))
        }
        const told = source ?? EXISTING_ACCOUNT
        track('white_label_source_submitted', { source: told, position: source ? ORGANIZATION_SOURCES.indexOf(source) + 1 : null, detail_filled: answer.detail.trim() !== '', seconds }, { set: { self_reported_source: told } })
        go('team')
    }

    const submitOrganization = () => {
        if (problem || !kind) {
            setPressed(true)
            if (problem) nameField.current?.focus()
            return track('white_label_start_continue_blocked', { missing: problem && !kind ? 'name_and_kind' : problem ? 'name' : 'kind' })
        }
        track('white_label_start_organization_submitted', { kind }, { set: { org_kind: kind } })
        if (steps.includes('source')) go('source')
        else void open()
    }

    const submitSource = () => {
        if (answer.source) return void open()
        setPressed(true)
        track('white_label_start_continue_blocked', { missing: 'source' })
    }

    const submit = (event: FormEvent) => {
        event.preventDefault()
        if (busy) return
        if (step === 'source') submitSource()
        else submitOrganization()
    }

    const checkName = () => {
        if (name) track('white_label_start_name_checked', { length: name.trim().length, problem: problem?.kind ?? null })
    }

    const close = () => track('white_label_start_closed', { step, seconds: secondsHere(), typed_name: name.trim() !== '' }, { leavingPage: true })

    return (
        <div className="flex h-dvh flex-col bg-card text-foreground">
            <StartHeader
                leading={
                    step === 'source' ? (
                        <Button type="button" variant="ghost" size="icon" aria-label={t('back')} disabled={busy} onClick={() => go('organization')}>
                            <ArrowLeftIcon />
                        </Button>
                    ) : (
                        <CloseLink href={step === 'team' ? welcomeHref(team.invites.length) : closeHref} onClick={close} />
                    )
                }
            >
                <StartStepper steps={steps} step={step} className="w-80 max-sm:hidden lg:w-96" />
            </StartHeader>
            <main className="flex min-h-0 flex-1">
                <FadeScroller step={step}>
                    <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-8 sm:py-14">
                        <StartStepper steps={steps} step={step} className="mb-8 sm:hidden" />
                        <StepTransition stepKey={step} direction={direction} mode="popLayout" className="space-y-6">
                            {step === 'team' ? (
                                <TeamStep userId={userId} email={email} team={team} />
                            ) : (
                                <form id={formId(step)} noValidate onSubmit={submit} className="space-y-6">
                                    {step === 'source' ? (
                                        <SourceStep answer={answer} onAnswer={setAnswer} pressed={pressed} />
                                    ) : (
                                        <OrganizationStep nameRef={nameField} name={name} onName={setName} onNameLeft={checkName} problem={problem} kind={kind} onKind={setKind} pressed={pressed} otherTeam={otherTeam} />
                                    )}
                                </form>
                            )}
                        </StepTransition>
                        <div className="mt-6 space-y-3">
                            {error && (
                                <motion.p {...MOTION.rise} role="alert" className="text-sm text-pretty text-destructive">
                                    {error}
                                </motion.p>
                            )}
                            <GlowButton fill busy={busy} inactive={!ready} aria-disabled={!ready || undefined} {...(step === 'team' ? { onClick: team.next } : { type: 'submit' as const, form: formId(step) })}>
                                {t('next')}
                            </GlowButton>
                            {step === 'team' && (
                                <Button type="button" variant="ghost" className="w-full text-muted-foreground" disabled={busy} onClick={team.skip}>
                                    {t('team.skip')}
                                </Button>
                            )}
                        </div>
                        {step === 'organization' && (
                            <div className="pt-10">
                                <AgencyQuote rating={rating} />
                            </div>
                        )}
                        {email && (
                            <div className="mt-auto pt-10">
                                <div className="flex items-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground">
                                    <ExpertAvatar initials={initialsFromName(email)} rounded="rounded-full" className="size-5 shrink-0 text-[9px]" />
                                    <span className="min-w-0 truncate">{t('signedInAs', { email })}</span>
                                </div>
                            </div>
                        )}
                    </div>
                </FadeScroller>
                <OnboardingPanel>
                    <LazyAgencyShowcase offer={null} />
                </OnboardingPanel>
            </main>
        </div>
    )
}

const formId = (step: StartStep) => `white-label-${step}`

// A column that scrolls on its own, faded at the edge that hides more. Each step opens on its top.
function FadeScroller({ step, children }: { step: StartStep; children: ReactNode }) {
    const [element, setElement] = useState<HTMLDivElement | null>(null)
    const mask = useScrollFade(element)
    useEffect(() => {
        element?.scrollTo({ top: 0 })
    }, [element, step])
    return (
        <div ref={setElement} style={{ maskImage: mask, WebkitMaskImage: mask }} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
            {children}
        </div>
    )
}
