import { describe, expect, it } from 'vitest'
import { DEFAULT_WORKSPACE_SETTINGS, FULL_ACCESS, WORKSPACE_ACCESS_PRESETS, WORKSPACE_FEATURE_GROUPS, WORKSPACE_FEATURES, effectiveWorkspaceFeatures, readWorkspaceSettings, workspaceSettingsSchema } from '@rerun/contracts'

describe('workspace features', () => {
    it('puts every feature in exactly one group of the console', () => {
        const grouped = Object.values(WORKSPACE_FEATURE_GROUPS).flat()
        expect([...grouped].sort()).toEqual([...WORKSPACE_FEATURES].sort())
    })

    it('gives every preset a value the schema accepts', () => {
        for (const features of Object.values(WORKSPACE_ACCESS_PRESETS)) expect(workspaceSettingsSchema.safeParse({ features }).success).toBe(true)
    })

    it('reads nothing stored as every feature open', () => {
        expect(readWorkspaceSettings(null)).toEqual(DEFAULT_WORKSPACE_SETTINGS)
        expect(readWorkspaceSettings({ features: 'nope' })).toEqual(DEFAULT_WORKSPACE_SETTINGS)
    })

    it('keeps the fallback for a feature the stored value does not know', () => {
        const stored = { features: { billing: false, coworkerConfig: 'view', ghost: false } }
        expect(readWorkspaceSettings(stored).features).toEqual({ ...FULL_ACCESS, billing: false, coworkerConfig: 'view' })
        const fallback = { features: { ...FULL_ACCESS, vault: false } }
        expect(readWorkspaceSettings({ features: { billing: false } }, fallback).features).toEqual({ ...FULL_ACCESS, vault: false, billing: false })
    })

    it('keeps the audit log open in settings stored before it could be closed, and closes it in use only', () => {
        const { auditLog: _unknownThen, ...storedBefore } = { ...FULL_ACCESS, billing: false }
        expect(readWorkspaceSettings({ features: storedBefore }).features.auditLog).toBe(true)
        expect(WORKSPACE_ACCESS_PRESETS.standard.auditLog).toBe(true)
        expect(WORKSPACE_ACCESS_PRESETS.useOnly.auditLog).toBe(false)
    })

    it('closes what would read a hidden make-up', () => {
        const features = effectiveWorkspaceFeatures({ ...FULL_ACCESS, coworkerConfig: 'hidden' })
        expect(features).toMatchObject({ computer: false, shareLinks: false, apiKeys: false, publish: true })
        expect(effectiveWorkspaceFeatures({ ...FULL_ACCESS, coworkerConfig: 'view' })).toEqual({ ...FULL_ACCESS, coworkerConfig: 'view' })
    })
})
