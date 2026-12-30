import { onboardingProfile } from '@rerun/analytics'
import { sectorById, type OnboardingState } from '@rerun/contracts'
import { useEffect, useMemo, useState } from 'react'

import { claimEngine, decideIndustry, engineAnswers, finishOnboarding, inviteMember, saveIntake, saveOnboardingApps, startWorkspace } from '@/api/onboarding'
import { useCaller } from '@/auth/useCaller'
import { useConnectors } from '@/components/connectors/useConnectors'
import { cachedOnboardingProgress } from '@/data/local-cache'
import { joinWorkspaceGroup, track } from '@/lib/analytics'
import { pushAvailable, pushPermission, turnOnPush } from '@/notifications/push'

import { BlockedNotice } from './notices'
import { OnboardingPurchase } from './OnboardingPurchase'
import { QuestionsView } from './questions/QuestionsView'
import { useQuestions, type QuestionsProgress, type QuestionStep } from './questions/useQuestions'
import { SetupScreen, type SetupPhase } from './SetupScreen'
import { setUpWorkspace } from './workspace-setup'

const RESUMABLE: readonly string[] = ['notifications', 'team', 'apps'] satisfies QuestionStep[]

// The onboarding of a new workspace on the phone: its questions, then the workspace and its machine
// start while the Chief of Staff wakes up and says hello. Where the store sells the plan to this build,
// its paywall comes first and the machine starts once the plan is bought; elsewhere the workspace
// starts without a card. `onRefused`: the hub turned the start away, where it stands is read again.
export function Onboarding({ state, onDone, onRefused }: { state: OnboardingState; onDone: () => void; onRefused: () => void }) {
    const caller = useCaller()
    const progress = caller ? cachedOnboardingProgress(caller.workspaceId) : null
    // Past the line of work, an app killed on a later question opens on it again.
    const [resume] = useState(() => {
        const kept = progress?.read()
        return state.stage === 'setup' && kept && RESUMABLE.includes(kept.step) ? ({ ...kept, sector: sectorById(kept.sector)?.id ?? null } as QuestionsProgress) : null
    })
    const [answered, setAnswered] = useState(state.stage === 'setup' && !resume)
    const [askNotifications, setAskNotifications] = useState<boolean | null>(pushAvailable ? null : false)
    const [typedName, setTypedName] = useState<string | null>(null)

    useEffect(() => {
        if (askNotifications !== null) return
        pushPermission().then(
            status => setAskNotifications(status === 'undetermined'),
            () => setAskNotifications(false)
        )
    }, [askNotifications])

    if (!answered && askNotifications !== null)
        return (
            <Questions
                state={state}
                askNotifications={askNotifications}
                resume={resume}
                onDone={firstName => {
                    progress?.forget()
                    setTypedName(firstName)
                    setAnswered(true)
                }}
            />
        )
    if (!answered) return null
    return <Setup firstName={state.firstName || typedName} onDone={onDone} onRefused={onRefused} />
}

function Questions({ state, askNotifications, resume, onDone }: { state: OnboardingState; askNotifications: boolean; resume: QuestionsProgress | null; onDone: (firstName: string | null) => void }) {
    const caller = useCaller()
    const { connectors } = useConnectors(null, { vault: false })
    const catalog = useMemo(() => connectors?.filter(connector => !connector.needsTeamActivation) ?? null, [connectors])
    const signedIn = () => {
        if (!caller) throw new Error('Signed out')
        return caller
    }
    const questions = useQuestions({
        knownFirstName: state.firstName || null,
        askNotifications,
        resume,
        decideIndustry: input => decideIndustry(signedIn(), input),
        saveIntake: async intake => {
            await saveIntake(signedIn(), intake)
            const industry = intake.industry ?? intake.decidedIndustry
            const profile = onboardingProfile({ sector: intake.sector ?? intake.industryLabel, industry })
            joinWorkspaceGroup(signedIn().workspaceId, profile)
            track('onboarding_step_completed', { step: 'sector', ...(intake.sector ? { answer: intake.sector } : {}), ...(industry ? { industry } : {}) }, { set: profile })
        },
        allowNotifications: async () => {
            await turnOnPush(signedIn())
        },
        invite: async email => {
            await inviteMember(signedIn(), email)
        },
        saveApps: apps => saveOnboardingApps(signedIn(), apps),
        onProgress: next => caller && cachedOnboardingProgress(caller.workspaceId).save(next),
        onStep: (step, done, skipped) => {
            if (!done) return track('onboarding_step_viewed', { step })
            // The line of work reports its own answer once it is saved.
            if (step === 'sector') return
            track('onboarding_step_completed', { step, ...(skipped ? { skipped } : {}), ...(step === 'team' ? { invites: questions.invites.length } : {}), ...(step === 'apps' ? { answer: questions.apps.join(',') } : {}) })
        },
        onDone: () => onDone(questions.firstName.trim() || null),
    })
    return <QuestionsView questions={questions} catalog={catalog} />
}

function Setup({ firstName, onDone, onRefused }: { firstName: string | null; onDone: () => void; onRefused: () => void }) {
    const caller = useCaller()
    const [phase, setPhase] = useState<SetupPhase>('machine')
    const [blocked, setBlocked] = useState(false)
    const [purchase, setPurchase] = useState(false)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        track('onboarding_step_viewed', { step: 'engine' })
    }, [])

    useEffect(() => {
        if (!caller) return
        let live = true
        const steps = { startWorkspace: () => startWorkspace(caller), claimEngine: () => claimEngine(caller), engineAnswers: () => engineAnswers(caller), finish: () => finishOnboarding(caller) }
        void setUpWorkspace(steps, () => live, { onPhase: next => live && setPhase(next) }).then(outcome => {
            if (!live || outcome === 'left') return
            if (outcome === 'ready') {
                track('onboarding_completed', { engine: true })
                return setPhase('ready')
            }
            if (outcome === 'refused') return onRefused()
            if (outcome === 'blocked') return setBlocked(true)
            if (outcome === 'purchase') return setPurchase(true)
            // Only a machine claimed and still waking may be entered anyway: a step that failed is tried again.
            setPhase(outcome === 'slow' ? 'slow' : 'failed')
        })
        return () => {
            live = false
        }
        // A refreshed token is not a new start: only a retry runs it again.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [Boolean(caller), attempt])

    // Past the wait, going in closes the onboarding: the machine finishes waking up behind the Home.
    const enterAnyway = () => {
        if (!caller) return
        finishOnboarding(caller).then(
            () => {
                track('onboarding_completed', { engine: false })
                onDone()
            },
            () => setPhase('slow')
        )
    }

    if (blocked) return <BlockedNotice />
    if (purchase)
        return (
            <OnboardingPurchase
                onPurchased={() => {
                    setPurchase(false)
                    setPhase('machine')
                    setAttempt(current => current + 1)
                }}
            />
        )
    return (
        <SetupScreen
            phase={phase}
            firstName={firstName}
            onEnter={phase === 'ready' ? onDone : enterAnyway}
            onRetry={() => {
                setPhase('machine')
                setAttempt(current => current + 1)
            }}
        />
    )
}
