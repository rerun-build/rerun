import { diskAlertLevel, type MachineReading, type MachineResources, type MachineTransition } from '@rerun/contracts'

// How the machine is doing, in one word: away while something stopped it, then full as soon as one of
// its resources is, then short of memory or of disk. Busy processors alone are left to the engine,
// which already puts the people who write first: they only count once they are full.
export type MachineMood = 'running' | 'memory' | 'disk' | 'full' | MachineTransition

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
