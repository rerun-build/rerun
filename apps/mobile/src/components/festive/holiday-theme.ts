import { bestEffort, isHolidaySeason } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'
import { useSyncExternalStore } from 'react'

// Kept on this device, on unless the person switched it off in the Preferences. Read at once on the
// first render, so a theme switched off never shows for a moment at launch.
const HOLIDAY_THEME_KEY = 'rerun.holiday-theme'
const SWITCHED_OFF = 'off'

let chosen: boolean | undefined
const listeners = new Set<() => void>()

function readChoice(): boolean {
    if (chosen !== undefined) return chosen
    try {
        chosen = SecureStore.getItem(HOLIDAY_THEME_KEY) !== SWITCHED_OFF
    } catch {
        chosen = true
    }
    return chosen
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

// By the date on the phone.
export function useHolidaySeason(): boolean {
    return isHolidaySeason(new Date())
}

export function useHolidayThemeChoice(): [boolean, (on: boolean) => void] {
    const on = useSyncExternalStore(subscribe, readChoice)
    const choose = (next: boolean) => {
        chosen = next
        listeners.forEach(listener => listener())
        bestEffort(next ? SecureStore.deleteItemAsync(HOLIDAY_THEME_KEY) : SecureStore.setItemAsync(HOLIDAY_THEME_KEY, SWITCHED_OFF), 'holiday-theme.save')
    }
    return [on, choose]
}
