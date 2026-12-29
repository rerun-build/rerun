import { bestEffort, isHolidaySeason } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'

import { moduleStore } from '@/lib/module-store'

// Kept on this device, on unless the person switched it off in the Preferences. Read at once on the
// first render, so a theme switched off never shows for a moment at launch.
const HOLIDAY_THEME_KEY = 'rerun.holiday-theme'
const SWITCHED_OFF = 'off'

function readChoice(): boolean {
    try {
        return SecureStore.getItem(HOLIDAY_THEME_KEY) !== SWITCHED_OFF
    } catch {
        return true
    }
}

const choice = moduleStore(readChoice)

// By the date on the phone.
export function useHolidaySeason(): boolean {
    return isHolidaySeason(new Date())
}

export function useHolidayThemeChoice(): [boolean, (on: boolean) => void] {
    const on = choice.useValue()
    const choose = (next: boolean) => {
        choice.set(next)
        bestEffort(next ? SecureStore.deleteItemAsync(HOLIDAY_THEME_KEY) : SecureStore.setItemAsync(HOLIDAY_THEME_KEY, SWITCHED_OFF), 'holiday-theme.save')
    }
    return [on, choose]
}
