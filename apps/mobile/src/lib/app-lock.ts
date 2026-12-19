import { bestEffort, reportBestEffortFailure } from '@rerun/contracts'
import { requireOptionalNativeModule } from 'expo'
import * as SecureStore from 'expo-secure-store'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { AppState, Platform } from 'react-native'

import { READABLE_WHEN_LOCKED, readWhenUnlocked } from '@/lib/keychain-read'

// The app asks for Face ID (Touch ID, the passcode) to open again once it has been in the background longer
// than the delay. Kept on the phone.

export const LOCK_DELAYS = [0, 60, 300, 900, 3600] as const
export type LockDelay = (typeof LOCK_DELAYS)[number]

export type AppLock = { on: boolean; delay: LockDelay }

type LocalAuthentication = typeof import('expo-local-authentication')

// A build installed before the module shipped gets this code over the air: importing the module there
// throws, so it is required only once the build has it, and the setting stays hidden otherwise.
function nativeLocalAuthentication(): LocalAuthentication | null {
    if (!requireOptionalNativeModule('ExpoLocalAuthentication')) return null
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-local-authentication') as LocalAuthentication
}

const localAuthentication = nativeLocalAuthentication()

const APP_LOCK_KEY = 'rerun.app-lock'
const DEFAULT_APP_LOCK: AppLock = { on: false, delay: 0 }

type Snapshot = { lock: AppLock; loaded: boolean }

let snapshot: Snapshot = { lock: DEFAULT_APP_LOCK, loaded: false }
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

export function parseAppLock(stored: string | null): AppLock {
    if (!stored) return DEFAULT_APP_LOCK
    try {
        const raw = JSON.parse(stored) as Partial<AppLock>
        return { on: raw.on === true, delay: LOCK_DELAYS.includes(raw.delay as LockDelay) ? (raw.delay as LockDelay) : 0 }
    } catch {
        return DEFAULT_APP_LOCK
    }
}

// The app opens locked once per run: signing in again later does not ask a second time.
let launchChecked = false

export function locksAtLaunch(lock: AppLock): boolean {
    const first = !launchChecked
    launchChecked = true
    return first && lock.on
}

// Whether coming back to the app asks to unlock it, `backgroundedAt` being when it left the screen.
export function shouldLock(lock: AppLock, backgroundedAt: number | null, now: number): boolean {
    return lock.on && backgroundedAt !== null && now - backgroundedAt >= lock.delay * 1000
}

function publish(next: Snapshot) {
    snapshot = next
    listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    loading ??= readWhenUnlocked(APP_LOCK_KEY)
        .then(stored => publish({ lock: parseAppLock(stored), loaded: true }))
        .catch(error => {
            reportBestEffortFailure(error, 'mobile.app-lock.load')
            publish({ lock: DEFAULT_APP_LOCK, loaded: true })
        })
    return () => {
        listeners.delete(listener)
    }
}

export function setAppLock(patch: Partial<AppLock>) {
    const lock = { ...snapshot.lock, ...patch }
    publish({ lock, loaded: true })
    bestEffort(SecureStore.setItemAsync(APP_LOCK_KEY, JSON.stringify(lock), READABLE_WHEN_LOCKED), 'mobile.app-lock.save')
}

export function useAppLock(): AppLock {
    return useSyncExternalStore(subscribe, () => snapshot).lock
}

// The splash screen stays until the setting is read, so a locked app never shows a conversation first.
export function useAppLockLoaded(): boolean {
    return useSyncExternalStore(subscribe, () => snapshot).loaded
}

export function useAppLockAvailable(): boolean {
    return localAuthentication !== null
}

// What unlocks the phone, for the words of the setting and of the locked screen.
export type Biometry = 'face' | 'touch' | 'fingerprint' | 'other'

export function useBiometry(): Biometry {
    const [biometry, setBiometry] = useState<Biometry>(Platform.OS === 'ios' ? 'face' : 'fingerprint')
    useEffect(() => {
        if (!localAuthentication) return
        const { AuthenticationType } = localAuthentication
        let live = true
        bestEffort(
            localAuthentication.supportedAuthenticationTypesAsync().then(types => {
                const kind: Biometry = Platform.OS === 'ios' ? (types.includes(AuthenticationType.FACIAL_RECOGNITION) ? 'face' : types.includes(AuthenticationType.FINGERPRINT) ? 'touch' : 'other') : types.includes(AuthenticationType.FINGERPRINT) ? 'fingerprint' : 'other'
                if (live) setBiometry(kind)
            }),
            'mobile.app-lock.biometry',
        )
        return () => {
            live = false
        }
    }, [])
    return biometry
}

// An iPhone with Face ID that Rerun may not use (turned off for it in the Settings, or no face enrolled):
// the lock falls back on the passcode and the page says where to allow it. Read again on coming back.
export function useFaceIdRefused(): boolean {
    const [refused, setRefused] = useState(false)
    useEffect(() => {
        if (!localAuthentication || Platform.OS !== 'ios') return
        const auth = localAuthentication
        let live = true
        const read = () =>
            bestEffort(
                Promise.all([auth.supportedAuthenticationTypesAsync(), auth.isEnrolledAsync()]).then(([types, enrolled]) => {
                    if (live) setRefused(types.includes(auth.AuthenticationType.FACIAL_RECOGNITION) && !enrolled)
                }),
                'mobile.app-lock.face-id',
            )
        read()
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') read()
        })
        return () => {
            live = false
            subscription.remove()
        }
    }, [])
    return refused
}

// `refused`: the phone has no biometry the app may use (Face ID turned off for Rerun, nothing enrolled).
export type UnlockResult = 'unlocked' | 'cancelled' | 'failed' | 'lockout' | 'refused'

export function unlockResultOf(result: { success: true } | { success: false; error: string }): UnlockResult {
    if (result.success) return 'unlocked'
    switch (result.error) {
        case 'lockout':
            return 'lockout'
        case 'not_available':
        case 'not_enrolled':
        case 'passcode_not_set':
            return 'refused'
        case 'user_cancel':
        case 'system_cancel':
        case 'app_cancel':
            return 'cancelled'
        default:
            return 'failed'
    }
}

// While the prompt is up: Android's passcode screen is an activity of its own, which sends the app to the
// background, and coming back from it must neither lock again nor ask a second time.
let authenticating = false

export function isAuthenticating(): boolean {
    return authenticating
}

export async function authenticate(promptMessage: string, cancelLabel: string): Promise<UnlockResult> {
    if (!localAuthentication) return 'refused'
    authenticating = true
    try {
        return unlockResultOf(await localAuthentication.authenticateAsync({ promptMessage, cancelLabel }))
    } finally {
        authenticating = false
    }
}
