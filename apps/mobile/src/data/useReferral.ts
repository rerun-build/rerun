import type { ReferralView } from '@rerun/contracts'

import { fetchReferral } from '@/api/referral'
import { useAuth } from '@/auth/AuthProvider'
import { useHub } from '@/data/hub-store'

// Refer a friend of the caller in this workspace: null while it loads, and where it cannot refer.
export function useReferral() {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const userId = me?.user.id
    const ready = accessToken && workspaceId !== undefined && userId
    const state = useHub<ReferralView | null>(ready ? `referral:${workspaceId}:${userId}` : null, () => fetchReferral({ accessToken: accessToken!, workspaceId: workspaceId! }))
    return { ...state, userId: userId ?? null, workspaceId: workspaceId ?? null }
}
