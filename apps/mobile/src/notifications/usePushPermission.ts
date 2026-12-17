import type { PermissionStatus } from 'expo-notifications'
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

import { useAuth } from '@/auth/AuthProvider'
import { pushAvailable, pushPermission, pushSyncSnapshot, registerDevice, subscribePushSync, turnOffPush, turnOnPush } from '@/notifications/push'

// Read again each time the app comes back, the person may have just flipped it in the phone's settings. Left
// unknown where push is not offered, so nothing asks to turn it on. `on` is whether this phone rings for the
// open workspace (RER-840), shared with every screen and with the launch that registers the token: the hub
// is asked again only for a workspace it has not answered for, after a failure, once the phone allows push,
// or until it learns whether this phone has a token: allowed in the phone's settings, push needs no restart (RER-1286).
export function usePushPermission() {
    const { session, me } = useAuth()
    const [status, setStatus] = useState<PermissionStatus | null>(null)
    const sync = useSyncExternalStore(subscribePushSync, pushSyncSnapshot)
    const userId = me?.user.id
    const workspaceId = me?.workspace.id
    const accessToken = session?.access_token
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null

    const syncIfNeeded = useEffectEvent((permission: PermissionStatus, justAllowed: boolean) => {
        if (!caller || permission !== 'granted') return
        const known = pushSyncSnapshot()
        if (justAllowed || known.failed || known.workspaceId !== caller.workspaceId || (known.on === null && !known.loading && !known.tokenless)) registerDevice(caller).catch(() => {})
    })

    useEffect(() => {
        if (!pushAvailable) return
        let cancelled = false
        let last: PermissionStatus | null = null
        const read = async () => {
            const permission = await pushPermission()
            if (cancelled) return
            const justAllowed = last !== null && last !== 'granted' && permission === 'granted'
            last = permission
            setStatus(permission)
            syncIfNeeded(permission, justAllowed)
        }
        read().catch(() => {})
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') read().catch(() => {})
        })
        return () => {
            cancelled = true
            subscription.remove()
        }
    }, [userId, workspaceId])

    const enable = async () => {
        if (!caller) return
        setStatus(await turnOnPush(caller).catch(() => pushPermission().catch(() => 'denied' as PermissionStatus)))
    }

    // The switch moves at once, and back where it was when the hub does not answer.
    const disable = async () => {
        if (caller) await turnOffPush(caller).catch(() => {})
    }

    const here = sync.workspaceId === workspaceId
    return {
        status,
        on: here ? sync.on : null,
        loading: status === 'granted' && (!here || sync.loading),
        failed: here && sync.failed,
        enable,
        disable,
    }
}
