// Whether the app's animations must stop for the battery, read without Electron.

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
