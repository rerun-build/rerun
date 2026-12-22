import type { MachineResources } from './health.js'
import { diskAlertLevel, type MachineMood, type MachineReading, type MachineTransition } from './machine.js'

// How the machine is doing, in one word: away while something stopped it, then full as soon as one of
// its resources is, then short of memory or of disk. Busy processors alone are left to the engine,
// which already puts the people who write first: they only count once they are full. The workspace
// menu of the web and the machine's line in the mobile app's settings both read it.
export function machineMood(resources: MachineResources | null, saturated: boolean, away: MachineTransition | null, reading: MachineReading | null): MachineMood {
    if (away) return away
    const disk = reading ? diskAlertLevel(reading.usedDiskGib, reading.diskGib) : null
    if (saturated || disk === 'full' || resources?.memory.state === 'full' || resources?.cpu.state === 'full' || resources?.disk.state === 'full') return 'full'
    if (resources?.memory.state === 'tight') return 'memory'
    if (disk === 'warn' || resources?.disk.state === 'tight') return 'disk'
    return 'running'
}

// A machine that lacks room: the menu then offers a larger one first.
export function isMachineStrained(mood: MachineMood): boolean {
    return mood === 'memory' || mood === 'disk' || mood === 'full'
}

export function isMachineAway(mood: MachineMood): mood is MachineTransition {
    return mood !== 'running' && !isMachineStrained(mood)
}

export type MachineMoodTone = 'success' | 'warning' | 'destructive' | 'brand' | 'muted'

// The colour of the machine's state dot, the same in the workspace menu of the web and in the mobile app.
export function machineMoodTone(mood: MachineMood): MachineMoodTone {
    if (mood === 'running') return 'success'
    if (mood === 'full') return 'destructive'
    if (mood === 'archived') return 'muted'
    return isMachineStrained(mood) ? 'warning' : 'brand'
}
