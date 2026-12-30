import { describe, expect, it } from 'vitest'
import { batteryMotionChoice, batteryMotionTracker, reducesMotionOnBattery } from '../src/main/battery-motion-state'

function setup(initial: { enabled: boolean; onBattery: boolean }) {
    const state = { ...initial }
    const sent: boolean[] = []
    const tracker = batteryMotionTracker({ enabled: () => state.enabled, onBattery: () => state.onBattery, send: (value) => sent.push(value) })
    return { state, sent, tracker }
}

describe('batteryMotionTracker', () => {
    it('never stops animations while the setting is off', () => {
        const { state, sent, tracker } = setup({ enabled: false, onBattery: false })
        state.onBattery = true
        tracker.refresh()
        expect(tracker.reducesMotion()).toBe(false)
        expect(sent).toEqual([])
    })

    it('stops them on battery and brings them back on the charger', () => {
        const { state, sent, tracker } = setup({ enabled: true, onBattery: false })
        state.onBattery = true
        tracker.refresh()
        expect(tracker.reducesMotion()).toBe(true)
        state.onBattery = false
        tracker.refresh()
        expect(tracker.reducesMotion()).toBe(false)
        expect(sent).toEqual([true, false])
    })

    it('sends nothing when the answer did not change', () => {
        const { state, sent, tracker } = setup({ enabled: true, onBattery: true })
        tracker.refresh()
        state.onBattery = true
        tracker.refresh()
        expect(sent).toEqual([])
    })

    it('applies the setting at once when it changes on battery', () => {
        const { state, sent, tracker } = setup({ enabled: false, onBattery: true })
        state.enabled = true
        tracker.refresh()
        state.enabled = false
        tracker.refresh()
        expect(sent).toEqual([true, false])
    })
})

describe('the battery setting', () => {
    it('stops animations on battery until the person says otherwise', () => {
        expect(reducesMotionOnBattery({})).toBe(true)
        expect(reducesMotionOnBattery({ batteryMotion: 'keep' })).toBe(false)
        expect(reducesMotionOnBattery({ batteryMotion: 'reduce' })).toBe(true)
    })

    it('does not take the `false` older shells stored with every other setting for a choice', () => {
        const stored = JSON.parse('{ "closeToTray": true, "reduceMotionOnBattery": false }')
        expect(reducesMotionOnBattery(stored)).toBe(true)
    })

    it('stores a choice only when that switch moved', () => {
        expect(batteryMotionChoice({ closeToTray: false })).toEqual({})
        expect(batteryMotionChoice({ reduceMotionOnBattery: false })).toEqual({ batteryMotion: 'keep' })
        expect(batteryMotionChoice({ reduceMotionOnBattery: true })).toEqual({ batteryMotion: 'reduce' })
    })
})
