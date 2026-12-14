'use client'

import { isHolidaySeason } from '@rerun/contracts'
import { useSyncExternalStore } from 'react'

// Kept on this device, on unless the person switched it off. The storage event carries the switch to
// the app's other windows (the desktop dock, the notch island) at once.
const HOLIDAY_THEME_STORAGE_KEY = 'rerun.holiday-theme'
const SWITCHED_OFF = 'off'

const listeners = new Set<() => void>()

function storedChoice(): boolean {
    try {
        return localStorage.getItem(HOLIDAY_THEME_STORAGE_KEY) !== SWITCHED_OFF
    } catch {
        return true
    }
}

function subscribe(onChange: () => void) {
    listeners.add(onChange)
    const onStorage = (event: StorageEvent) => {
        if (event.key === HOLIDAY_THEME_STORAGE_KEY || event.key === null) onChange()
    }
    window.addEventListener('storage', onStorage)
    return () => {
        listeners.delete(onChange)
        window.removeEventListener('storage', onStorage)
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
    listeners.forEach(listener => listener())
}
