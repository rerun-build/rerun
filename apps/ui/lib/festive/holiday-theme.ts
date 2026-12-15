'use client'

import { isHolidaySeason } from '@rerun/contracts'
import { useSyncExternalStore } from 'react'

import { storedPreferenceListeners } from '@/lib/stored-preference'

// Kept on this device, on unless the person switched it off. The storage event carries the switch to
// the app's other windows (the desktop dock, the notch island) at once.
const HOLIDAY_THEME_STORAGE_KEY = 'rerun.holiday-theme'
const SWITCHED_OFF = 'off'

const { subscribe, notify } = storedPreferenceListeners(HOLIDAY_THEME_STORAGE_KEY)

function storedChoice(): boolean {
    try {
        return localStorage.getItem(HOLIDAY_THEME_STORAGE_KEY) !== SWITCHED_OFF
    } catch {
        return true
    }
}

const subscribeToNothing = () => () => {}

// Read in the browser: the date where the person is, never the server's. False on the server, so the
// page is drawn undressed and dresses up once it runs.
export function useHolidaySeason(): boolean {
    return useSyncExternalStore(subscribeToNothing, () => isHolidaySeason(new Date()), () => false)
}

export function useHolidayThemeChoice(): boolean {
    return useSyncExternalStore(subscribe, storedChoice, () => false)
}

export function useHolidayTheme(): boolean {
    const season = useHolidaySeason()
    const chosen = useHolidayThemeChoice()
    return season && chosen
}

export function setHolidayTheme(on: boolean) {
    try {
        if (on) localStorage.removeItem(HOLIDAY_THEME_STORAGE_KEY)
        else localStorage.setItem(HOLIDAY_THEME_STORAGE_KEY, SWITCHED_OFF)
    } catch {}
    notify()
}
