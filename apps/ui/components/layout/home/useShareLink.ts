'use client'

import { clearSearchParams } from '@/lib/clear-search-params'
import { shareLinkStepOf } from '@/lib/deep-links/template-link'
import { useAgentShareStore } from '@/stores/agent-share.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useOnboardingStore } from '@/stores/onboarding.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'

// A coworker share link `?share=<token>`, the twin of `?template=`: the token is parked (persisted)
// until the workspace is ready to install it, and the effect replays then.
export function useShareLink() {
    const searchParams = useSearchParams()
    const { user, workspace } = useSession()
    const foremanWaitlisted = useForemanStore(state => state.waitlisted)

    const shareLinkStarted = useRef(false)
    useEffect(() => {
        const token = searchParams.get('share') ?? useOnboardingStore.getState().pendingShareLink
        if (!token || shareLinkStarted.current || !workspace || !user) return
        const step = shareLinkStepOf(workspace, foremanWaitlisted)
        if (step !== 'open') {
            if (step === 'park_and_close') useAgentShareStore.getState().closeLink()
            useOnboardingStore.getState().setPendingShareLink(token)
            clearSearchParams('share')
            return
        }
        useAgentShareStore.getState().openLink(token)
        shareLinkStarted.current = true
        useOnboardingStore.getState().clearPendingShareLink()
        clearSearchParams('share')
    }, [searchParams, user, workspace, foremanWaitlisted])
}
