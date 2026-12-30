import { describe, expect, it } from 'vitest'
import { READ_ONLY_OFF_TOOLS, TOOL_KEYS } from '@rerun/contracts'

import { capabilityLockedBy, leavesReadOnly, matchingPreset, presetPatch, readOnlyOfferedTo, switchesOf } from '@/components/agent/capability-presets'

const unlocked = () => false

function switchesAfter(patch: ReturnType<typeof presetPatch>) {
    return [...TOOL_KEYS.map(family => ({ family, enabled: patch.tools[family] })), { family: 'self', enabled: patch.selfImprovement?.enabled }]
}

describe('capability presets', () => {
    it('reads back the preset it wrote', () => {
        for (const preset of ['full', 'readOnly', 'chatOnly'] as const) {
            const patch = presetPatch(preset, unlocked)
            expect(matchingPreset(switchesAfter(patch), unlocked, patch.readOnly), preset).toBe(preset)
        }
    })

    it('reads a default coworker as full access, creating coworkers left to a person', () => {
        expect(presetPatch('full', unlocked).tools).not.toHaveProperty('createAgent')
        expect(presetPatch('chatOnly', unlocked).tools.createAgent).toBe(false)
        const defaults = { tools: Object.fromEntries(TOOL_KEYS.map(family => [family, family !== 'createAgent'])), selfImprovement: { enabled: true } }
        expect(matchingPreset(switchesOf(defaults as never), unlocked, false)).toBe('full')
    })

    it('turns off in read only every capability the engine holds off, and keeps the files to read', () => {
        const patch = presetPatch('readOnly', unlocked)
        expect(patch.readOnly).toBe(true)
        for (const family of READ_ONLY_OFF_TOOLS) expect(family === 'self' ? patch.selfImprovement?.enabled : patch.tools[family], family).toBe(false)
        expect(patch.tools.filesystem).toBe(true)
        expect(patch.tools.web).toBe(true)
    })

    it('is custom once a switch was set by hand, and stays read only while the engine holds it', () => {
        const switches = switchesAfter(presetPatch('full', unlocked)).map(entry => (entry.family === 'web' ? { ...entry, enabled: false } : entry))
        expect(matchingPreset(switches, unlocked, false)).toBeNull()
        expect(matchingPreset(switches, unlocked, true)).toBe('readOnly')
    })

    it('still has full access once kept out of calls on Settings › Add-ons', () => {
        const without = (family: string) => switchesAfter(presetPatch('full', unlocked)).map(entry => (entry.family === family ? { ...entry, enabled: false } : entry))
        expect(matchingPreset(without('meetings'), unlocked, false)).toBe('full')
        expect(presetPatch('full', unlocked).tools.meetings).toBe(true)
        expect(presetPatch('chatOnly', unlocked).tools.meetings).toBe(false)
    })

    it('leaves read only when a capability it turns off is turned on', () => {
        expect(leavesReadOnly('shell', true)).toBe(true)
        expect(leavesReadOnly('self', true)).toBe(true)
        expect(leavesReadOnly('shell', false)).toBe(false)
        expect(leavesReadOnly('web', true)).toBe(false)
    })

    it('leaves the capabilities a kind locks out of the patch and of the match', () => {
        const locked = capabilityLockedBy('foreman')
        const patch = presetPatch('chatOnly', locked)
        expect(patch.tools).not.toHaveProperty('hub')
        const config = { tools: Object.fromEntries(TOOL_KEYS.map(family => [family, patch.tools[family] ?? true])), selfImprovement: { enabled: patch.selfImprovement?.enabled ?? true } }
        expect(matchingPreset(switchesOf(config as never), locked, false)).toBe('chatOnly')
    })

    it('offers read only to a coworker, never to the Chief of Staff', () => {
        expect(readOnlyOfferedTo('some-coworker')).toBe(true)
        expect(readOnlyOfferedTo('foreman')).toBe(false)
    })
})
