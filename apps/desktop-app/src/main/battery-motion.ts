import { BrowserWindow, powerMonitor } from 'electron'
import { IPC_EVENTS } from '../shared/ipc-channels'
import { batteryMotionTracker, reducesMotionOnBattery, type BatteryMotionTracker } from './battery-motion-state'
import { readSettings } from './settings'

// Electron tells a change of power source on macOS and Windows only.
export const batteryMotionSupported = process.platform === 'darwin' || process.platform === 'win32'

let tracker: BatteryMotionTracker | null = null

// Created once the app is ready: powerMonitor answers nothing before.
function batteryMotion(): BatteryMotionTracker {
    tracker ??= batteryMotionTracker({
        enabled: () => batteryMotionSupported && reducesMotionOnBattery(readSettings()),
        onBattery: () => powerMonitor.isOnBatteryPower(),
        send: (reducesMotion) => {
            // The dock, the island and Quick ask are pages of the app too, each in its own window.
            for (const window of BrowserWindow.getAllWindows()) {
                if (!window.isDestroyed()) window.webContents.send(IPC_EVENTS.batteryMotion, reducesMotion)
            }
        },
    })
    return tracker
}

export function batteryReducesMotion(): boolean {
    return batteryMotion().reducesMotion()
}

export function refreshBatteryMotion(): void {
    batteryMotion().refresh()
}

export function startBatteryMotion(): void {
    if (!batteryMotionSupported) return
    batteryMotion()
    powerMonitor.on('on-battery', refreshBatteryMotion)
    powerMonitor.on('on-ac', refreshBatteryMotion)
}
