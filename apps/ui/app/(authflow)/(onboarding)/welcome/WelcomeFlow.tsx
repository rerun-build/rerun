'use client'

import { claimWelcomeEngineAction, finishWelcomeAction, welcomeEngineAnswersAction } from '@/app/api/_actions/welcome-engine.actions'
import { finishWelcomeTeamAction, saveWelcomeSectorAction, saveWelcomeViewAction } from '@/app/api/_actions/welcome.actions'
import { OnboardingPage } from '@/components/onboarding/OnboardingPage'
import { LazyMembersPanel, LazyProofPanel, LazyShowcase, LazyTeamPanel, LazyViewPanel } from '@/components/onboarding/panels/LazyPanels'
import { WelcomeSignOutButton } from '@/components/onboarding/WelcomeSignOutButton'
import { WelcomeWorkspaceSwitcher } from '@/components/onboarding/WelcomeWorkspaceSwitcher'
import { EngineWaitlistDialog } from '@/components/dialogs/EngineWaitlistDialog'
import { EngineStep, type EngineProgress } from '@/components/onboarding/welcome/EngineStep'
import { SectorStep, type SectorAnswer } from '@/components/onboarding/welcome/SectorStep'
import { TeamStep, type SentInvite } from '@/components/onboarding/welcome/TeamStep'
import { ViewStep } from '@/components/onboarding/welcome/ViewStep'
import { useErrorText } from '@/hooks/useErrorText'
import { accountLabel } from '@/lib/auth/placeholder-email'
import type { ActionFailure } from '@/lib/i18n/action-error'
import { sectorById, type SectorId, sleep, type TemplateCategory } from '@rerun/contracts'
import { SECTOR_TOOLS, type WorkToolSlug } from '@/lib/onboarding/work-tools'
import type { StarterRole } from '@/lib/onboarding/starter-roles.server'
import { ONBOARDING_STEPS, type OnboardingStep } from '@/lib/onboarding/step'
import { rememberWorkspaceView, type WorkspaceView } from '@/lib/workspace-view'
import { onboardingProfile, type OnboardingProfile } from '@rerun/analytics'
import { joinWorkspaceGroup, track } from '@rerun/analytics/client'
import { isSubscriptionEntitled } from '@rerun/cloud/billing'
import { OnboardingTrialStep } from '@rerun/cloud/billing.client'
import { useSession } from '@/supabase/session/SessionProvider'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'

export type WelcomeAnswers = {
    sector: SectorId | null
    sectorLabel: string
    industry: TemplateCategory | null
    view: WorkspaceView
    invites: SentInvite[]
    tools: WorkToolSlug[]
    forClients: boolean | null
}

type QuestionStep = 'industry' | 'team' | 'view'

const QUESTIONS: QuestionStep[] = ['industry', 'team', 'view']

// How long the machine gets to answer before the page offers to try again or go in anyway.
const ENGINE_PATIENCE_MS = 90_000
const ENGINE_POLL_MS = 2_000

// The three questions, one at a time in the onboarding page: each answer is saved as it is given and
// moves to the next. Then the trial, paid for in the page with the billing dialog's checkout, and the
// machine, whose milestones the Chief of Staff's orb reads out before it hands them over to the app. `afterQuestions` is the step the server
// resolved for the end of the questions: the trial, or the machine where the workspace is already
// entitled or nothing is sold. With no machine left in the pool, the waitlist wall opens over the
// trial.
export function WelcomeFlow({ initialStep, afterQuestions, initial, starterRoles, firstName, next, waitlisted, canSwitchWorkspace, userCount }: { initialStep: OnboardingStep; afterQuestions: OnboardingStep; initial: WelcomeAnswers; starterRoles: Record<string, StarterRole>; firstName: string | null; next: string; waitlisted: boolean; canSwitchWorkspace: boolean; userCount: number }) {
    const errorText = useErrorText()
    const router = useRouter()
    const { session, workspace } = useSession()
    const entitled = isSubscriptionEntitled(workspace?.subscription_status)
    const [step, setStep] = useState<OnboardingStep>(initialStep)
    const [direction, setDirection] = useState(1)
    const [sector, setSector] = useState<SectorAnswer>({ sector: initial.sector, label: initial.sectorLabel })
    const [tools, setTools] = useState<WorkToolSlug[]>(initial.tools)
    const [forClients, setForClients] = useState<boolean | null>(initial.forClients)
    // Until they touch the logos, the tools follow the line of work they pick: a guess, not an answer.
    const [toolsPicked, setToolsPicked] = useState(initial.tools.length > 0)
    const pickSector = (next: SectorAnswer) => {
        setSector(next)
        if (!toolsPicked) setTools(next.sector ? SECTOR_TOOLS[next.sector] : [])
    }
    const pickTools = (next: WorkToolSlug[]) => {
        setToolsPicked(true)
        setTools(next)
    }
    // The industry an answer was filed under, with the words it was decided for.
    const [filed, setFiled] = useState<{ label: string; industry: TemplateCategory | null }>({ label: initial.sectorLabel, industry: initial.industry })
    const [view, setView] = useState<WorkspaceView>(initial.view)
    const [invites, setInvites] = useState<SentInvite[]>(initial.invites)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const viewed = useRef<OnboardingStep | null>(null)
    useEffect(() => {
        if (viewed.current === step) return
        viewed.current = step
        track('onboarding_step_viewed', { step })
    }, [step])

    const go = (target: OnboardingStep) => {
        setError(null)
        setDirection(ONBOARDING_STEPS.indexOf(target) < ONBOARDING_STEPS.indexOf(step) ? -1 : 1)
        setStep(target)
    }

    // `profile` is the answer as it is set on the person and on the workspace group.
    const saved = (result: { ok: true } | ActionFailure, completed: QuestionStep, target: OnboardingStep, { skipped = false, view: chosenView, answer, industry, invites: invited, profile }: { skipped?: boolean; view?: WorkspaceView; answer?: string; industry?: TemplateCategory; invites?: number; profile?: OnboardingProfile } = {}) => {
        setSaving(false)
        if (!result.ok) {
            setError(errorText(result))
            return
        }
        track('onboarding_step_completed', { step: completed, skipped, ...(chosenView ? { view: chosenView } : {}), ...(answer ? { answer } : {}), ...(industry ? { industry } : {}), ...(invited !== undefined ? { invites: invited } : {}) }, profile ? { set: profile } : undefined)
        if (profile && workspace) joinWorkspaceGroup(workspace.id, profile)
        go(target)
    }

    const submitSector = async () => {
        setSaving(true)
        setError(null)
        const result = await saveWelcomeSectorAction(sector.sector ? { sector: sector.sector } : { label: sector.label }, tools, forClients)
        if (!result.ok) return saved(result, 'industry', 'team')
        track('onboarding_tools_answered', { count: tools.length, changed: toolsPicked })
        setFiled({ label: sector.sector ? '' : sector.label, industry: result.industry })
        const answer = sector.sector ?? sector.label.trim()
        saved(result, 'industry', 'team', { answer, industry: result.industry, profile: onboardingProfile({ sector: answer, industry: result.industry }) })
    }

    const finishTeam = async () => {
        setSaving(true)
        setError(null)
        saved(await finishWelcomeTeamAction(), 'team', 'view', { skipped: invites.length === 0, invites: invites.length, profile: onboardingProfile({ invites: invites.length }) })
    }

    // Kept on this device as the view the app opens in once the onboarding is done.
    const submitView = async () => {
        setSaving(true)
        setError(null)
        rememberWorkspaceView(view)
        saved(await saveWelcomeViewAction(view), 'view', afterQuestions, { view })
    }

    // The webhook writes the trial onto the workspace, which the session follows in realtime: the
    // machine starts.
    useEffect(() => {
        if (step !== 'trial' || !entitled) return
        track('onboarding_step_completed', { step: 'trial' })
        setError(null)
        setDirection(1)
        setStep('engine')
    }, [step, entitled])

    const [engine, setEngine] = useState<EngineProgress>({ done: [], ready: false, failed: false })
    const [entering, setEntering] = useState(false)
    const attempt = useRef(0)
    const startEngine = useCallback(async () => {
        const token = (attempt.current += 1)
        const live = () => attempt.current === token
        setEngine({ done: ['trial'], ready: false, failed: false })
        const claim = await claimWelcomeEngineAction().catch(() => null)
        if (!live()) return
        if (!claim?.ok) {
            setError(claim ? errorText(claim) : null)
            setEngine({ done: ['trial'], ready: false, failed: true })
            return
        }
        setEngine({ done: ['trial', 'machine'], ready: false, failed: false })
        const deadline = Date.now() + ENGINE_PATIENCE_MS
        while (live() && !(await welcomeEngineAnswersAction().catch(() => false))) {
            if (Date.now() > deadline) return setEngine({ done: ['trial', 'machine'], ready: false, failed: true })
            await sleep(ENGINE_POLL_MS)
        }
        if (!live()) return
        const finished = await finishWelcomeAction().catch(() => null)
        if (!live()) return
        if (!finished?.ok) {
            setError(finished ? errorText(finished) : null)
            return setEngine({ done: ['trial', 'machine', 'engine'], ready: false, failed: true })
        }
        setEngine({ done: ['trial', 'machine', 'engine'], ready: true, failed: false })
    }, [errorText])

    useEffect(() => {
        if (step !== 'engine' || waitlisted) return
        setError(null)
        void startEngine()
        return () => {
            attempt.current += 1
        }
    }, [step, waitlisted, startEngine])

    const enter = async () => {
        setEntering(true)
        if (!engine.ready) {
            const finished = await finishWelcomeAction().catch(() => null)
            if (!finished?.ok) {
                setEntering(false)
                return setError(finished ? errorText(finished) : null)
            }
        }
        track('onboarding_completed', { engine: engine.ready })
        router.replace(next)
        router.refresh()
    }

    const back = () => go(QUESTIONS[Math.max(0, QUESTIONS.indexOf(step as QuestionStep) - 1)])
    const content =
        step === 'industry' ? (
        <SectorStep answer={sector} onChange={pickSector} tools={tools} onToolsChange={pickTools} forClients={forClients} onForClientsChange={setForClients} onSubmit={() => void submitSector()} saving={saving} error={error} />
    ) : step === 'team' ? (
        <TeamStep invites={invites} onInvited={sent => setInvites(current => [...current, sent])} onDone={() => void finishTeam()} onBack={back} saving={saving} error={error} />
    ) : step === 'view' ? (
        <ViewStep view={view} onView={setView} onSubmit={() => void submitView()} onBack={back} saving={saving} error={error} />
    ) : step === 'trial' ? (
        <OnboardingTrialStep onBack={() => go('view')} waitlisted={waitlisted} userCount={userCount} />
    ) : (
        <EngineStep firstName={firstName} progress={engine} error={error} onRetry={() => void startEngine()} onEnter={() => void enter()} entering={entering} />
    )

    const t = useTranslations('onboarding.sectors')
    const picked = sectorById(sector.sector)
    const email = accountLabel(session?.user?.email)
    const panel =
        step === 'industry' ? (
            <LazyTeamPanel industry={picked?.category ?? (sector.label === filed.label ? filed.industry : null)} sector={sector.sector} label={picked ? t(`${picked.id}.label`) : sector.label} roles={starterRoles} />
        ) : step === 'team' ? (
            <LazyMembersPanel name={firstName ?? email ?? ''} email={email} invites={invites.map(invite => invite.email)} />
        ) : step === 'view' ? (
            <LazyViewPanel view={view} onView={setView} person={firstName ?? email ?? ''} />
        ) : step === 'trial' ? (
            <LazyProofPanel userCount={userCount} />
        ) : (
            <LazyShowcase />
        )

    const question = QUESTIONS.indexOf(step as QuestionStep)
    const waitlistUp = waitlisted && (step === 'trial' || step === 'engine')
    // Someone who created this workspace by mistake goes back to the one they were in, from any step.
    const switcher = canSwitchWorkspace ? <WelcomeWorkspaceSwitcher /> : undefined
    const corner = (
        <div className="flex w-full min-w-0 items-center gap-2">
            {switcher}
            <WelcomeSignOutButton />
        </div>
    )

    return (
        <>
            <OnboardingPage stepKey={step} direction={direction} corner={corner} hideLogo={step === 'engine'} progress={question === -1 ? undefined : { index: question, count: QUESTIONS.length }} panel={panel}>
                {content}
            </OnboardingPage>
            <EngineWaitlistDialog open={waitlistUp} corner={switcher} />
        </>
    )
}
