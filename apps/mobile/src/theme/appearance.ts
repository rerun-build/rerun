import { bestEffort } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'
import { useEffect, useState } from 'react'
import { Appearance, AppState } from 'react-native'

export type AppearancePreference = 'system' | 'light' | 'dark'

export const APPEARANCE_LABELS: Record<AppearancePreference, 'appearanceSystem' | 'appearanceLight' | 'appearanceDark'> = { system: 'appearanceSystem', light: 'appearanceLight', dark: 'appearanceDark' }

const APPEARANCE_KEY = 'rerun.appearance'
// Readable by a launch on a locked phone, and unlike the session it follows the person to a new iPhone.
const READABLE_WHEN_LOCKED = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }

let current: AppearancePreference = 'system'

export function parseAppearance(stored: string | null): AppearancePreference {
    return stored === 'light' || stored === 'dark' ? stored : 'system'
}

// Overriding the scheme app-wide, rather than in the theme context, is what makes the glass, the
// native menus and the SwiftUI views follow too.
export function applyAppearance(preference: AppearancePreference) {
    current = preference
    Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference)
}

// Read before the splash hides, so the app never shows a frame in the wrong theme. iOS launches the app
// in the background after an update, often with the phone locked: `null` then, read again in front.
export async function loadAppearance(): Promise<AppearancePreference | null> {
    let stored: string | null
    try {
        stored = await SecureStore.getItemAsync(APPEARANCE_KEY)
    } catch {
        if (AppState.currentState !== 'active') return null
        stored = null
    }
    const preference = parseAppearance(stored)
    applyAppearance(preference)
    // Builds before RER-1343 saved it readable only while unlocked: saved again, the next locked launch reads it.
    if (stored !== null) bestEffort(SecureStore.setItemAsync(APPEARANCE_KEY, stored, READABLE_WHEN_LOCKED), 'mobile.appearance.resave')
    return preference
}

export function useAppearancePreference(): [AppearancePreference, (preference: AppearancePreference) => void] {
    const [preference, setPreference] = useState(current)

    const choose = (next: AppearancePreference) => {
        setPreference(next)
        applyAppearance(next)
        SecureStore.setItemAsync(APPEARANCE_KEY, next, READABLE_WHEN_LOCKED)
    }

    return [preference, choose]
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
