'use client'

import { createAgentWithSetupAction } from '@/app/api/_actions/services.actions'
import { claimSpaceAction } from '@/app/api/_actions/space.actions'
import { rebaseOffset } from '@/lib/onboarding/target-space'
import { useBoardStore } from '@/stores/board.store'
import { useOnboardingStore, type PendingFirstAgent } from '@/stores/onboarding.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { toast } from 'sonner'
import { useErrorText } from '@/hooks/useErrorText'
import { useTranslations } from 'next-intl'

// Claims a Space from the pool and creates the parked first-agent draft inside it. Shared by the
// trial start (BillingDialog) and the post-payment return (PostPaymentDialog). Resolves to false
// when there is no parked draft (nothing to do); throws on a claim/create failure after toasting.
export function useStartPendingAgent() {
    const { workspace } = useSession()
    const finalizeAgentCreation = useBoardStore(s => s.finalizeAgentCreation)
    const setStartingFirstAgent = useBoardStore(s => s.setStartingFirstAgent)
    const t = useTranslations('builder.boardToasts')
    const errorText = useErrorText()

    return async function startPendingAgent(): Promise<boolean> {
        if (!workspace) return false
        const draft = useOnboardingStore.getState().pendingFirstAgent
        if (!draft) return false

        // There is a draft to create: switch the grid to the loading state. Onboarding's placeholder shows
        // a spinner until the realtime insert of the real space (which sets the flag back to false),
        // instead of showing "Click to recruit" again. On failure it is set back to false right here.
        setStartingFirstAgent(true)
        try {
            // The Box name is resolved server-side (naming.service): the users row read here arrives through
            // realtime and sometimes lags a turn behind the end of the survey.
            const claim = await claimSpaceAction({ workspaceId: workspace.id })
            if (!claim.ok) {
                toast.error(t('prepareBoxFailed'), { description: errorText(claim) })
                throw new Error(claim.error)
            }

            // The agent lands where the user dropped it on the ghost block, rebased onto the Space just
            // claimed. With no anchor (a draft from before placement), the server chooses.
            const anchor = draft.offset ? rebaseOffset(draft.offset, claim) : undefined
            const res = await createAgentWithSetupAction({ name: draft.name, description: draft.description, look: draft.look, serviceSlugs: draft.serviceSlugs, workspaceId: workspace.id, spaceId: claim.spaceId, col: anchor?.col, row: anchor?.row, model: draft.model, emailLocalPart: draft.emailLocalPart })
            if (!res.ok) {
                toast.error(t('startCoworkerFailed'), { description: errorText(res) })
                // Taken while the draft was parked: the next try draws an address rather than failing again.
                if (res.code === 'coworkerAddressTaken' || res.code === 'coworkerAddressInvalid') useOnboardingStore.setState(state => ({ pendingFirstAgent: state.pendingFirstAgent && withoutAddress(state.pendingFirstAgent) }))
                throw new Error(res.error)
            }

            // Agent really placed: the only moment the draft is cleaned up (store + localStorage).
            useOnboardingStore.getState().clearPendingFirstAgent()
            for (const agent of res.agents) useBoardStore.getState()._onAgentInsert(agent)
            finalizeAgentCreation(res.agentId, draft.description, draft.kickoff, draft.name)
            return true
        } catch (e) {
            setStartingFirstAgent(false)
            throw e
        }
    }
}

function withoutAddress({ emailLocalPart: _dropped, ...draft }: PendingFirstAgent): PendingFirstAgent {
    return draft
}
