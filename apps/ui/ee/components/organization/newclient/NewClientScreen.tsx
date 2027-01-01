'use client'

import { track } from '@rerun/analytics/client'
import type { WorkspaceRegion } from '@rerun/cloud/engines'
import type { CheckoutProof } from '@rerun/cloud/testimonials.server'
import { trialEndDate, WHITE_LABEL_MIN_WORKSPACES, type AiDataSettings, type OpenRouterModel } from '@rerun/contracts'
import { shortDate } from '@rerun/i18n/format'
import { useCurrency } from '@rerun/ui/forms'
import { useClientValue } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Dialog } from '@/components/ui/dialog'
import { loadAiModelsAction } from '@/ee/actions/organization-ai-profiles.actions'
import { createClientAction, createWaitingClientAction } from '@/ee/actions/organization-start.actions'
import { CONSOLE_GETTING_STARTED, CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import type { CreatedClient } from '@/ee/lib/organizations/new-client'
import { isStepOver, setupStepsOf } from '@/ee/lib/organizations/setup'
import { wantedWorkspaces } from '@/ee/lib/organizations/wanted-workspaces'
import type { WaitingClient } from '@/ee/services/organization-activation.service'
import type { AiModelsPage } from '@/ee/services/organization-ai-profiles.service'
import { useErrorText } from '@/hooks/useErrorText'
import { randomUuid } from '@/lib/random-uuid'

import { attempt, isStale } from '../attempt'
import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { wholeCredits } from '../input'
import { useConsoleChange } from '../useConsoleChange'
import { markConsoleChanged, useConsoleData } from '../useConsoleData'
import { useOpenClient } from '../useOpenClient'
import { ClientLimit } from './ClientLimit'
import { clientForm, clientKey, invitedBy } from './draft'
import { NewClientWizard } from './NewClientWizard'
import type { PlanOutcome } from './plan-outcome'
import { NotCreatedDialog, ReadyDialog, ReturningDialog } from './ReadyDialog'
import { TrialCheckout } from './TrialCheckout'
import { useNewClientDraft } from './useNewClientDraft'
import { usePlanOutcome } from './usePlanOutcome'
import { usePlanSession } from './usePlanSession'
import { useProfileEditor } from './useProfileEditor'

type NewClientScreenProps = {
    // Filled in before, and still without its workspace.
    waiting: WaitingClient | null
    regions: WorkspaceRegion[]
    aiData: AiDataSettings
    models: AiModelsPage
    openRouterModels: OpenRouterModel[]
    proof: CheckoutProof
    returnedFrom: string | null
}

type End = { state: 'ready'; client: CreatedClient } | { state: 'notCreated'; name: string; error: string | null }

export function NewClientScreen({ waiting, regions, aiData, models, openRouterModels, proof, returnedFrom }: NewClientScreenProps) {
    const t = useTranslations('organization.newClient')
    const locale = useLocale()
    const router = useRouter()
    const errorText = useErrorText()
    const { planNotStarted: startsPlan = false, billingNotice, placesTaken, maxWorkspaces, reserveMicros, setup, reload } = useConsole()
    const block = useWriteBlock(startsPlan ? 'owner' : 'admin')
    const profileBlock = useWriteBlock('owner')
    const trialEnd = billingNotice?.status === 'trialing' ? billingNotice.date : null
    const creditsLocked = startsPlan || trialEnd !== null

    const ai = useConsoleData<AiModelsPage>(models, loadAiModelsAction)
    const { draft, change } = useNewClientDraft({ waiting: waiting?.client ?? null, regions, aiData, profiles: ai.data.profiles, picksProfile: !profileBlock })
    const editor = useProfileEditor(ai, openRouterModels, profile => change({ aiProfileId: profile.id }))

    const [paying, setPaying] = useState(false)
    const [confirming, setConfirming] = useState(false)
    const [problem, setProblem] = useState<string | null>(null)
    const [trialUsed, setTrialUsed] = useState(waiting?.trialRefused ?? false)
    // The count picked on rerun.build is kept in this browser.
    const wanted = useClientValue(wantedWorkspaces, null)
    const [chosen, setWorkspaces] = useState(waiting?.workspaces ?? null)
    const workspaces = chosen ?? wanted ?? WHITE_LABEL_MIN_WORKSPACES
    const [creating, setCreating] = useState(false)
    const [requestId] = useState(randomUuid)
    const [end, setEnd] = useState<End | null>(null)
    const [ownTrialEnd] = useState(() => trialEndDate().toISOString())

    const trial = !trialUsed
    // A session is sold in one currency: picking the other opens a new one.
    const { currency } = useCurrency()
    const plan = usePlanSession(startsPlan && paying ? { key: `${trial}:${currency}:${clientKey(draft, aiData)}`, trial, currency, workspaces, form: () => clientForm(draft, aiData) } : null)

    const viewed = useRef(false)
    useEffect(() => {
        if (viewed.current) return
        viewed.current = true
        track('white_label_new_client_viewed', { first: startsPlan, trialing: trialEnd !== null, resumed: waiting !== null })
    }, [startsPlan, trialEnd, waiting])

    const stepsLeft = setup !== null && setupStepsOf(setup).some(step => step.id !== 'client' && !isStepOver(step))
    const back = stepsLeft || startsPlan ? { label: t('back'), href: CONSOLE_GETTING_STARTED } : { label: t('backToWorkspaces'), href: CONSOLE_SECTIONS.workspaces! }

    // The layout above still believes the plan has not started.
    const leave = () => {
        router.push(stepsLeft ? CONSOLE_GETTING_STARTED : CONSOLE_SECTIONS.workspaces!)
        router.refresh()
    }

    const finish = (client: CreatedClient) => {
        setPaying(false)
        setEnd({ state: 'ready', client })
        track('white_label_client_ready_viewed', { invited: client.invited.length })
        markConsoleChanged()
        void reload()
    }

    const onOutcome = (outcome: PlanOutcome) => {
        if (outcome.state === 'ready') {
            if (!outcome.client) return leave()
            if (outcome.client.state === 'created') return finish(outcome.client)
            track('white_label_client_failed', { stage: 'after_card', error_code: 'not_created' })
            setPaying(false)
            return setEnd({ state: 'notCreated', name: outcome.client.name, error: null })
        }
        if (outcome.workspaces) setWorkspaces(outcome.workspaces)
        plan.retry()
        if (outcome.state === 'trialUsed') {
            track('white_label_trial_used_shown', {})
            setTrialUsed(true)
            setProblem(null)
        } else setProblem(t('checkout.notCharged'))
        setPaying(true)
    }
    const { settling, returning, confirmed } = usePlanOutcome(returnedFrom, onOutcome)

    const create = async () => {
        if (creating) return
        setCreating(true)
        const form = clientForm(draft, aiData)
        if (draft.credits > 0 && !creditsLocked) {
            form.append('credits', String(draft.credits))
            form.append('requestId', requestId)
        }
        const result = await attempt(() => createClientAction(form))
        setCreating(false)
        if (result.ok) return finish(result.client)
        track('white_label_client_failed', { stage: 'after_card', error_code: result.code ?? 'generic' })
        toast.error(errorText(result))
        if (isStale(result)) router.refresh()
        void reload()
    }

    const submit = () => {
        track('white_label_new_client_submitted', { has_logo: draft.logo !== null, invited: invitedBy(draft).length, region: draft.region, ai_region: draft.aiRegion })
        if (!startsPlan) return void create()
        track('white_label_trial_dialog_opened', { workspaces, trial })
        setProblem(null)
        setPaying(true)
    }

    const retryWaiting = async (name: string) => {
        setCreating(true)
        const result = await attempt(createWaitingClientAction)
        setCreating(false)
        if (!result.ok) return setEnd({ state: 'notCreated', name, error: errorText(result) })
        if (result.client) finish(result.client)
        else leave()
    }

    const closeCheckout = () => {
        if (confirming || settling) return
        track('white_label_trial_dialog_closed', { workspaces, trial })
        setPaying(false)
    }

    const opening = useConsoleChange<'open'>(reload)
    const openClient = useOpenClient(opening.run, 'new_client', () => 'open')

    if (!startsPlan && !end && !returning && placesTaken >= maxWorkspaces) return <ClientLimit back={back} />
    return (
        <>
            <NewClientWizard
                draft={draft}
                onChange={change}
                startsPlan={startsPlan}
                regions={regions}
                back={back}
                block={block}
                busy={creating && !end}
                startsOn={waiting ? 'ai' : 'client'}
                profiles={ai.data.profiles}
                keys={ai.data.keys}
                openRouterModels={openRouterModels}
                reserve={wholeCredits(reserveMicros)}
                creditsLocked={creditsLocked}
                profileBlock={profileBlock}
                onNewProfile={editor.create}
                onEditProfile={editor.edit}
                onStep={step => track('white_label_new_client_step_viewed', { step })}
                onSubmit={submit}
            />
            {editor.dialog}
            <Dialog open={paying} onOpenChange={open => !open && closeCheckout()}>
                {paying && (
                    <TrialCheckout
                        workspaces={workspaces}
                        onWorkspaces={setWorkspaces}
                        trial={trial}
                        endDate={shortDate(ownTrialEnd, locale)}
                        proof={proof}
                        session={plan.session}
                        refusal={plan.refusal}
                        settling={settling}
                        problem={problem}
                        onRetry={plan.retry}
                        onConfirming={now => {
                            setConfirming(now)
                            if (now) setProblem(null)
                        }}
                        onConfirmed={confirmed}
                    />
                )}
            </Dialog>
            {returning && <ReturningDialog slow={settling === 'slow'} />}
            {end?.state === 'notCreated' && <NotCreatedDialog name={end.name} trial={trial} retrying={creating} error={end.error} onRetry={() => void retryWaiting(end.name)} onLeave={leave} />}
            {end?.state === 'ready' && (
                <ReadyDialog
                    client={end.client}
                    trialEndsAt={trialEnd ?? (startsPlan && trial ? ownTrialEnd : null)}
                    backLabel={stepsLeft ? t('ready.steps') : t('ready.workspaces')}
                    opening={opening.pending !== null}
                    onOpen={() => {
                        track('white_label_ready_next_clicked', { target: 'open' })
                        void openClient({ id: end.client.workspaceId, name: end.client.name })
                    }}
                    onCopied={() => track('white_label_ready_next_clicked', { target: 'copy_link' })}
                    onBack={() => {
                        track('white_label_ready_next_clicked', { target: 'back' })
                        leave()
                    }}
                />
            )}
        </>
    )
}
