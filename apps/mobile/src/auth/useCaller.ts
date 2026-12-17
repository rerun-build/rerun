import { useMemo } from 'react'

import type { Caller } from '@/api/client'
import { useAuth } from '@/auth/AuthProvider'

// The same object while the session and the workspace stay the same: a screen can put it in the
// dependencies of an effect without loading again on every render.
export function useCaller(): Caller | null {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    return useMemo(() => (accessToken && workspaceId !== undefined ? { accessToken, workspaceId } : null), [accessToken, workspaceId])
}
