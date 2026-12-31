import { describe, expect, it } from 'vitest'
import { READ_ONLY_OFF_TOOLS, TOOL_KEYS, agentConfigSchema } from '@rerun/contracts'

import { capabilityLockedBy, leavesReadOnly, matchingPreset, presetPatch, readOnlyOfferedTo, switchesOf } from '@/components/agent/capability-presets'

type CapabilityConfig = Parameters<typeof matchingPreset>[2]

const unlocked = () => false
const NEW_COWORKER = agentConfigSchema.parse({ name: 'freya' })

function configAfter(patch: ReturnType<typeof presetPatch>, before: CapabilityConfig = NEW_COWORKER): CapabilityConfig {
    return { ...before, ...patch, readOnly: patch.readOnly ?? before.readOnly, selfImprovement: { ...before.selfImprovement, ...patch.selfImprovement } }
}

function switchesAfter(patch: ReturnType<typeof presetPatch>) {
    return [...TOOL_KEYS.map(family => ({ family, enabled: patch.tools[family] })), { family: 'self', enabled: patch.selfImprovement?.enabled }]
}

describe('capability presets', () => {
    it('reads back the preset it wrote', () => {
        for (const preset of ['full', 'readOnly', 'chatOnly'] as const) {
            const patch = presetPatch(preset, unlocked)
            expect(matchingPreset(switchesAfter(patch), unlocked, configAfter(patch)), preset).toBe(preset)
        }
    })

    it('reads a default coworker as full access, creating coworkers left to a person', () => {
        expect(presetPatch('full', unlocked).tools).not.toHaveProperty('createAgent')
        expect(presetPatch('chatOnly', unlocked).tools.createAgent).toBe(false)
        const defaults = { tools: Object.fromEntries(TOOL_KEYS.map(family => [family, family !== 'createAgent'])), selfImprovement: { enabled: true } }
        expect(matchingPreset(switchesOf(defaults as never), unlocked, NEW_COWORKER)).toBe('full')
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
        expect(matchingPreset(switches, unlocked, NEW_COWORKER)).toBeNull()
        expect(matchingPreset(switches, unlocked, { ...NEW_COWORKER, readOnly: true })).toBe('readOnly')
    })

    it('still has full access once kept out of calls on Settings › Add-ons', () => {
        const without = (family: string) => switchesAfter(presetPatch('full', unlocked)).map(entry => (entry.family === family ? { ...entry, enabled: false } : entry))
        expect(matchingPreset(without('meetings'), unlocked, NEW_COWORKER)).toBe('full')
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
        expect(matchingPreset(switchesOf(config as never), locked, NEW_COWORKER)).toBe('chatOnly')
    })

    it('puts back with full access the settings a new coworker has', () => {
        const { tools: _tools, ...settings } = presetPatch('full', unlocked)
        expect(Object.keys(settings).sort()).toEqual(['browserAllowedSites', 'browserFreshSession', 'browserKeepConsentBanners', 'paidDataAlwaysAllow', 'readOnly', 'selfImprovement', 'skillWriting'])
        expect(NEW_COWORKER).toMatchObject(settings)
    })

    it.each([
        { browserAllowedSites: ['notion.so'] },
        { browserKeepConsentBanners: true },
        { browserFreshSession: true },
        { paidDataAlwaysAllow: true },
        { skillWriting: false },
        { selfImprovement: { ...NEW_COWORKER.selfImprovement, allowToolInstall: false } },
        { selfImprovement: { ...NEW_COWORKER.selfImprovement, allowSoulEdit: false } },
        { selfImprovement: { ...NEW_COWORKER.selfImprovement, autoMemory: false } },
    ])('is custom once a setting was moved, and full access puts it back: %o', moved => {
        const full = presetPatch('full', unlocked)
        const config = { ...NEW_COWORKER, ...moved }
        expect(matchingPreset(switchesAfter(full), unlocked, config)).toBeNull()
        expect(matchingPreset(switchesAfter(full), unlocked, configAfter(full, config))).toBe('full')
    })

    it('only counts the settings of what chat only leaves on', () => {
        const patch = presetPatch('chatOnly', unlocked)
        const chatOnly = configAfter(patch)
        expect(matchingPreset(switchesAfter(patch), unlocked, { ...chatOnly, paidDataAlwaysAllow: true })).toBe('chatOnly')
        expect(matchingPreset(switchesAfter(patch), unlocked, { ...chatOnly, skillWriting: false })).toBeNull()
        expect(patch).not.toHaveProperty('browserAllowedSites')
    })

    it('opens nothing a person closed when it sets read only', () => {
        expect(Object.keys(presetPatch('readOnly', unlocked)).sort()).toEqual(['readOnly', 'selfImprovement', 'tools'])
        expect(presetPatch('readOnly', unlocked).selfImprovement).toEqual({ enabled: false })
    })

    it('ignores the setting of a capability the panel does not show', () => {
        const switches = switchesAfter(presetPatch('full', unlocked)).filter(entry => entry.family !== 'paidData')
        expect(matchingPreset(switches, unlocked, { ...NEW_COWORKER, paidDataAlwaysAllow: true })).toBe('full')
    })

    it.each(['full', 'chatOnly'] as const)('writes nothing of the Chief of Staff the engine refuses with %s', preset => {
        const patch = presetPatch(preset, capabilityLockedBy('foreman'))
        expect(patch).not.toHaveProperty('selfImprovement')
        expect(patch).not.toHaveProperty('readOnly')
    })

    it('leaves the learning settings of the Chief of Staff out of its preset', () => {
        const locked = capabilityLockedBy('foreman')
        const patch = presetPatch('full', locked)
        const selfImprovement = { ...NEW_COWORKER.selfImprovement, allowToolInstall: false, allowSoulEdit: false }
        expect(matchingPreset(switchesAfter(patch), locked, { ...NEW_COWORKER, selfImprovement })).toBe('full')
    })

    it('offers read only to a coworker, never to the Chief of Staff', () => {
        expect(readOnlyOfferedTo('some-coworker')).toBe(true)
        expect(readOnlyOfferedTo('foreman')).toBe(false)
    })
})
