import type { WelcomeStage } from '@rerun/contracts'
import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

import { useAuth } from '@/auth/AuthProvider'
import { readMachineHealth, useMachineWelcome } from '@/data/machine-transition'

const STAGE_POLL_MS = 4_000
// The last coworkers wake and the bar fills before the app is handed back.
export const READY_MS = 2_200

// The web's welcome after a long absence: null on a workspace that did not sleep. Reading the machine is
// what wakes it, so it is read here as the app opens or comes back in front, whatever is on screen: a
// screen under a sheet reads nothing, and its next read is a minute away when the first one is lost.
export function useWelcomeStage(): WelcomeStage | null {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const stage = useMachineWelcome()
    const waking = stage !== null
    const [welcomed, setWelcomed] = useState<number | null>(null)
    if (waking && workspaceId !== undefined && welcomed !== workspaceId) setWelcomed(workspaceId)

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        let retry: ReturnType<typeof setTimeout> | undefined
        let left = false
        const look = async () => {
            const read = await readMachineHealth({ accessToken, workspaceId })
            clearTimeout(retry)
            if (!read && !left && AppState.currentState === 'active') retry = setTimeout(() => void look(), STAGE_POLL_MS)
        }
        void look()
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') void look()
        })
        return () => {
            left = true
            clearTimeout(retry)
            subscription.remove()
        }
    }, [accessToken, workspaceId])

    useEffect(() => {
        if (!waking || !accessToken || !workspaceId) return
        const timer = setInterval(() => readMachineHealth({ accessToken, workspaceId }), STAGE_POLL_MS)
        return () => clearInterval(timer)
    }, [waking, accessToken, workspaceId])

    useEffect(() => {
        if (waking || welcomed === null) return
        const timer = setTimeout(() => setWelcomed(null), READY_MS)
        return () => clearTimeout(timer)
    }, [waking, welcomed])

    return stage ?? (welcomed !== null && welcomed === workspaceId ? 'ready' : null)
}
