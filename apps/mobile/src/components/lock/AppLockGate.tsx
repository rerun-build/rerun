import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState, Modal, Platform, StyleSheet, View } from 'react-native'
import { FullWindowOverlay } from 'react-native-screens'
import { useTranslations } from 'use-intl'

import { authenticate, isAuthenticating, locksAtLaunch, shouldLock, useAppLock, useAppLockAvailable, useBiometry, type UnlockResult } from '@/lib/app-lock'
import { useStableCallback } from '@/lib/use-stable-callback'

import { LockScreen, PrivacyCover, type LockPhase } from './LockScreen'

// Over every screen, sheets and modals included: iOS draws it in a window of its own; on Android a modal is
// a window of its own too, so only another one, opened after it, covers the viewer or a sheet left open.
function Overlay({ children }: { children: ReactNode }) {
    const layer = <View style={StyleSheet.absoluteFill}>{children}</View>
    if (Platform.OS === 'ios') return <FullWindowOverlay>{layer}</FullWindowOverlay>
    return (
        <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>
            {layer}
        </Modal>
    )
}

const PHASE_OF: Record<Exclude<UnlockResult, 'unlocked'>, LockPhase> = { cancelled: 'idle', failed: 'failed', lockout: 'lockout', refused: 'refused' }

export function AppLockGate({ onSignOut }: { onSignOut: () => void }) {
    const t = useTranslations('mobileSettings.lock')
    const available = useAppLockAvailable()
    const lock = useAppLock()
    const biometry = useBiometry()
    const [locked, setLocked] = useState(() => available && locksAtLaunch(lock))
    const [phase, setPhase] = useState<LockPhase>('idle')
    const [away, setAway] = useState(false)
    const backgroundedAt = useRef<number | null>(null)
    const lockedNow = useRef(locked)
    // Locked out of sight (a launch in the background, or leaving while locked): asks once back in front.
    const promptOnReturn = useRef(false)

    useEffect(() => {
        lockedNow.current = locked
    }, [locked])

    const unlock = useStableCallback(async () => {
        if (isAuthenticating()) return
        setPhase('scanning')
        const result = await authenticate(t('prompt'), t('cancel'))
        if (result === 'unlocked') {
            setLocked(false)
            setPhase('idle')
        } else setPhase(PHASE_OF[result])
    })

    useEffect(() => {
        if (!locked) return
        if (AppState.currentState === 'active') void unlock()
        else promptOnReturn.current = true
    }, [locked, unlock])

    useEffect(() => {
        if (!available) return
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') {
                setAway(true)
                if (state === 'background' && !isAuthenticating()) {
                    backgroundedAt.current ??= Date.now()
                    if (lockedNow.current) promptOnReturn.current = true
                }
                return
            }
            setAway(false)
            if (!lockedNow.current && shouldLock(lock, backgroundedAt.current, Date.now())) {
                setPhase('idle')
                setLocked(true)
            } else if (lockedNow.current && promptOnReturn.current) {
                void unlock()
            }
            promptOnReturn.current = false
            backgroundedAt.current = null
        })
        return () => subscription.remove()
    }, [available, lock, unlock])

    if (!available) return null
    if (locked) {
        return (
            <Overlay>
                <LockScreen phase={phase} biometry={biometry} onUnlock={() => void unlock()} onSignOut={onSignOut} />
            </Overlay>
        )
    }
    // The cover only hides: the Face ID sheet of the lock's own page also makes the app inactive.
    if (lock.on && away) {
        return (
            <Overlay>
                <PrivacyCover />
            </Overlay>
        )
    }
    return null
}
