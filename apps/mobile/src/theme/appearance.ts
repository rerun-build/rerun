import { bestEffort, reportBestEffortFailure } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'
import { useEffect, useState } from 'react'
import { Appearance, AppState } from 'react-native'

import { READABLE_WHEN_LOCKED } from '@/lib/keychain-read'
import { moduleStore } from '@/lib/module-store'

export type AppearancePreference = 'system' | 'light' | 'dark'

export const APPEARANCE_LABELS: Record<AppearancePreference, 'appearanceSystem' | 'appearanceLight' | 'appearanceDark'> = { system: 'appearanceSystem', light: 'appearanceLight', dark: 'appearanceDark' }

const APPEARANCE_KEY = 'rerun.appearance'

const applied = moduleStore<AppearancePreference>(() => 'system')

export function parseAppearance(stored: string | null): AppearancePreference {
    return stored === 'light' || stored === 'dark' ? stored : 'system'
}

// Overriding the scheme app-wide, rather than in the theme context, is what makes the glass, the
// native menus and the SwiftUI views follow too.
export function applyAppearance(preference: AppearancePreference) {
    applied.set(preference)
    Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference)
}

// Read before the splash hides, so the app never shows a frame in the wrong theme. iOS launches the app
// in the background after an update, often with the phone locked: `null` then, read again in front.
export async function loadAppearance(): Promise<AppearancePreference | null> {
    let stored: string | null
    try {
        stored = await SecureStore.getItemAsync(APPEARANCE_KEY)
    } catch (error) {
        if (AppState.currentState !== 'active') return null
        reportBestEffortFailure(error, 'mobile.appearance.read')
        stored = null
    }
    const preference = parseAppearance(stored)
    applyAppearance(preference)
    // Builds before RER-1343 saved it readable only while unlocked: saved again, the next locked launch reads it.
    if (stored !== null) bestEffort(SecureStore.setItemAsync(APPEARANCE_KEY, stored, READABLE_WHEN_LOCKED), 'mobile.appearance.resave')
    return preference
}

export function useAppearancePreference(): [AppearancePreference, (preference: AppearancePreference) => void] {
    return [applied.useValue(), chooseAppearance]
}

function chooseAppearance(next: AppearancePreference) {
    applyAppearance(next)
    bestEffort(SecureStore.setItemAsync(APPEARANCE_KEY, next, READABLE_WHEN_LOCKED), 'mobile.appearance.save')
}

export function useAppearanceLoaded(): boolean {
    const [loaded, setLoaded] = useState(false)

    useEffect(() => {
        let live = true
        let read = false
        const load = () =>
            loadAppearance().then(preference => {
                if (preference === null) return
                read = true
                if (live) setLoaded(true)
            })
        void load()
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active' && !read) void load()
        })
        return () => {
            live = false
            subscription.remove()
        }
    }, [])

    return loaded
}
