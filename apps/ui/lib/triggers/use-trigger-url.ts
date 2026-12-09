'use client'

import { triggerPath } from '@/lib/triggers/trigger-path'
import { useSession } from '@/supabase/session/SessionProvider'
import { useSyncExternalStore } from 'react'

const neverChanges = () => () => {}

// Built client-side rather than fetched: the token already came down with the trigger, and the
// origin the user is browsing is the one they should paste into the other service.
//
// Reading `window` during render would make the first client paint disagree with the server, which
// React reports as a hydration mismatch and repairs by throwing the subtree away. The server snapshot
// is empty instead, so both sides start from the same relative path.
export function useTriggerUrl(agentId: string, slug: string, token: string): string {
    const path = triggerPath(agentId, useSession().workspace?.id ?? 0, slug, token)
    const origin = useSyncExternalStore(
        neverChanges,
        () => window.location.origin,
        () => '',
    )
    return `${origin}${path}`
}
