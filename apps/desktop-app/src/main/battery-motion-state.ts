// Whether the app's animations must stop for the battery, read without Electron.

import type { DesktopSettings } from '@rerun/contracts'
import type { ShellSettings } from './settings'

// On until the person turns it off.
export function reducesMotionOnBattery(settings: Pick<ShellSettings, 'batteryMotion'>): boolean {
    return settings.batteryMotion !== 'keep'
}

// Stored only when this very switch moved: a default written along with another setting would pass for a choice.
export function batteryMotionChoice(patch: Partial<DesktopSettings>): Pick<ShellSettings, 'batteryMotion'> {
    if (typeof patch.reduceMotionOnBattery !== 'boolean') return {}
    return { batteryMotion: patch.reduceMotionOnBattery ? 'reduce' : 'keep' }
}

export type BatteryMotionSource = {
    // The person's setting: stop animations on battery.
    enabled(): boolean
    onBattery(): boolean
    send(reducesMotion: boolean): void
}

export type BatteryMotionTracker = {
    reducesMotion(): boolean
    // Sends the answer to the pages when it differs from the one they last got.
    refresh(): void
}

export function batteryMotionTracker(source: BatteryMotionSource): BatteryMotionTracker {
    const reducesMotion = () => source.enabled() && source.onBattery()
    let sent = reducesMotion()
    return {
        reducesMotion,
        refresh() {
            const next = reducesMotion()
            if (next === sent) return
            sent = next
            source.send(next)
        },
    }
}
