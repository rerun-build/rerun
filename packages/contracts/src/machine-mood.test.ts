import { describe, expect, it } from 'vitest'

import type { MachineResources } from './health.js'
import type { MachineReading } from './machine.js'
import { isMachineAway, isMachineStrained, machineMood, machineMoodTone } from './machine-mood.js'

type States = { memory?: 'ok' | 'tight' | 'full'; cpu?: 'ok' | 'tight' | 'full'; disk?: 'ok' | 'tight' | 'full' }

const resources = ({ memory = 'ok', cpu = 'ok', disk = 'ok' }: States = {}): MachineResources => ({
    sampledAt: '2026-12-20T10:00:00Z',
    isolated: true,
    memory: { state: memory, usedMb: 4000, limitMb: 14000, availableMb: 10000, pressure: null, oomKills: 0 },
    cpu: { state: cpu, pressure: 0 },
    disk: { state: disk, freeMb: 30000, totalMb: 60000 },
})

const reading = (usedDiskGib: number | null): MachineReading => ({ size: 'medium', diskGib: 60, usedDiskGib })

describe('machineMood', () => {
    it('runs while nothing is short, and before the engine or the host said anything', () => {
        expect(machineMood(resources(), false, null, reading(20))).toBe('running')
        expect(machineMood(null, false, null, null)).toBe('running')
    })

    it('says what stopped the machine before anything else', () => {
        expect(machineMood(resources({ memory: 'full' }), true, 'updating', reading(59))).toBe('updating')
        expect(machineMood(null, false, 'archived', null)).toBe('archived')
    })

    it('is full as soon as one resource is, or the host sees it saturated', () => {
        expect(machineMood(null, true, null, null)).toBe('full')
        expect(machineMood(resources({ memory: 'full' }), false, null, null)).toBe('full')
        expect(machineMood(resources({ cpu: 'full' }), false, null, null)).toBe('full')
        expect(machineMood(resources(), false, null, reading(54))).toBe('full')
    })

    it('names the memory, then the disk, when one runs short; busy processors alone do not count', () => {
        expect(machineMood(resources({ memory: 'tight', disk: 'tight' }), false, null, null)).toBe('memory')
        expect(machineMood(resources(), false, null, reading(48))).toBe('disk')
        expect(machineMood(resources({ disk: 'tight' }), false, null, null)).toBe('disk')
        expect(machineMood(resources({ cpu: 'tight' }), false, null, null)).toBe('running')
    })

    it('tells a machine short of room from one that is away', () => {
        expect(isMachineStrained('memory')).toBe(true)
        expect(isMachineStrained('running')).toBe(false)
        expect(isMachineAway('restarting')).toBe(true)
        expect(isMachineAway('full')).toBe(false)
        expect(isMachineAway('running')).toBe(false)
    })

    it('colours the dot green while running, orange short of room, red when full, grey archived, in the brand while away', () => {
        expect(machineMoodTone('running')).toBe('success')
        expect(machineMoodTone('memory')).toBe('warning')
        expect(machineMoodTone('disk')).toBe('warning')
        expect(machineMoodTone('full')).toBe('destructive')
        expect(machineMoodTone('archived')).toBe('muted')
        expect(machineMoodTone('updating')).toBe('brand')
    })
})
