import { describe, expect, it } from 'vitest'
import { DEFAULT_WORKSPACE_SETTINGS, FULL_ACCESS, RERUN_BRAND, WORKSPACE_ACCESS_PRESETS, WORKSPACE_FEATURE_GROUPS, WORKSPACE_FEATURES, effectiveWorkspaceFeatures, hasChiefOfStaff, ownWorkspaceSettings, readWorkspaceSettings, sessionReplaysOf, withOrganizationSetting, withUnsentFeaturesOf, workspaceSettingsInputSchema, workspaceSettingsSchema } from '@rerun/contracts'

describe('workspace features', () => {
    it('puts every feature in exactly one group of the console', () => {
        const grouped = Object.values(WORKSPACE_FEATURE_GROUPS).flat()
        expect([...grouped].sort()).toEqual([...WORKSPACE_FEATURES].sort())
    })

    it('gives every preset a value the schema accepts', () => {
        for (const features of Object.values(WORKSPACE_ACCESS_PRESETS)) expect(workspaceSettingsSchema.safeParse({ features }).success).toBe(true)
    })

    it('reads nothing stored as every feature open but the Chief of Staff', () => {
        expect(DEFAULT_WORKSPACE_SETTINGS.features).toEqual({ ...FULL_ACCESS, chiefOfStaff: false })
        expect(readWorkspaceSettings(null)).toEqual(DEFAULT_WORKSPACE_SETTINGS)
        expect(readWorkspaceSettings({ features: 'nope' })).toEqual(DEFAULT_WORKSPACE_SETTINGS)
    })

    it('keeps the fallback for a feature the stored value does not know', () => {
        const stored = { features: { billing: false, coworkerConfig: 'view', ghost: false } }
        expect(readWorkspaceSettings(stored).features).toEqual({ ...FULL_ACCESS, chiefOfStaff: false, billing: false, coworkerConfig: 'view' })
        const fallback = { features: { ...FULL_ACCESS, vault: false } }
        expect(readWorkspaceSettings({ features: { billing: false } }, fallback).features).toEqual({ ...FULL_ACCESS, vault: false, billing: false })
    })

    it('keeps the audit log open in settings stored before it could be closed, and closes it in use only', () => {
        const { auditLog: _unknownThen, ...storedBefore } = { ...FULL_ACCESS, billing: false }
        expect(readWorkspaceSettings({ features: storedBefore }).features.auditLog).toBe(true)
        expect(WORKSPACE_ACCESS_PRESETS.standard.auditLog).toBe(true)
        expect(WORKSPACE_ACCESS_PRESETS.useOnly.auditLog).toBe(false)
    })

    it('keeps the Chief of Staff off until the organization gives it', () => {
        const storedBefore = Object.fromEntries(Object.entries(FULL_ACCESS).filter(([feature]) => feature !== 'chiefOfStaff'))
        expect(readWorkspaceSettings({ features: storedBefore }).features.chiefOfStaff).toBe(false)
        expect(readWorkspaceSettings({ features: { ...storedBefore, chiefOfStaff: true } }).features.chiefOfStaff).toBe(true)
        expect(workspaceSettingsSchema.safeParse({ features: storedBefore }).success).toBe(false)
        expect(withUnsentFeaturesOf(workspaceSettingsInputSchema.parse({ features: storedBefore }), { features: { ...FULL_ACCESS, chiefOfStaff: true } }).features.chiefOfStaff).toBe(true)
        expect(WORKSPACE_ACCESS_PRESETS.useOnly.chiefOfStaff).toBe(false)
    })

    it('keeps incoming webhooks as Routines left them in settings stored before they had a switch, and closes them in use only', () => {
        const storedBefore = Object.fromEntries(Object.entries(FULL_ACCESS).filter(([feature]) => feature !== 'triggers'))
        expect(readWorkspaceSettings({ features: { ...storedBefore, routines: false } }).features).toMatchObject({ routines: false, triggers: false })
        expect(readWorkspaceSettings({ features: storedBefore }).features).toMatchObject({ routines: true, triggers: true })
        expect(readWorkspaceSettings({ features: { ...storedBefore, routines: false, triggers: true } }).features).toMatchObject({ routines: false, triggers: true })
        const useOnlyBefore = Object.fromEntries(Object.entries(WORKSPACE_ACCESS_PRESETS.useOnly).filter(([feature]) => feature !== 'triggers'))
        expect(readWorkspaceSettings({ features: useOnlyBefore }).features.triggers).toBe(false)
        expect(withUnsentFeaturesOf(workspaceSettingsInputSchema.parse({ features: storedBefore }), { features: { ...FULL_ACCESS, triggers: false } }).features.triggers).toBe(false)
        expect(withUnsentFeaturesOf(workspaceSettingsInputSchema.parse({ features: { ...storedBefore, triggers: true } }), { features: { ...FULL_ACCESS, triggers: false } }).features.triggers).toBe(true)
        expect(WORKSPACE_ACCESS_PRESETS.standard.triggers).toBe(true)
        expect(WORKSPACE_ACCESS_PRESETS.useOnly.triggers).toBe(false)
    })

    it('leaves the credits open in settings stored before they could be closed, and in every shortcut', () => {
        const storedBefore = Object.fromEntries(Object.entries({ ...FULL_ACCESS, billing: false }).filter(([feature]) => feature !== 'credits'))
        expect(readWorkspaceSettings({ features: storedBefore }).features.credits).toBe(true)
        expect(readWorkspaceSettings({ features: { ...storedBefore, credits: false } }).features.credits).toBe(false)
        expect(withUnsentFeaturesOf(workspaceSettingsInputSchema.parse({ features: storedBefore }), { features: { ...FULL_ACCESS, credits: false } }).features.credits).toBe(false)
        expect(withUnsentFeaturesOf(workspaceSettingsInputSchema.parse({ features: { ...storedBefore, credits: true } }), { features: { ...FULL_ACCESS, credits: false } }).features.credits).toBe(true)
        for (const preset of Object.values(WORKSPACE_ACCESS_PRESETS)) expect(preset.credits).toBe(true)
    })

    it('gives every workspace of Rerun its Chief of Staff, and an organization\'s only once it is on', () => {
        const nordlys = { ...RERUN_BRAND, organizationId: 'org-nordlys', name: 'Nordlys' }
        expect(hasChiefOfStaff(RERUN_BRAND, { chiefOfStaff: false })).toBe(true)
        expect(hasChiefOfStaff(nordlys, { chiefOfStaff: false })).toBe(false)
        expect(hasChiefOfStaff(nordlys, { chiefOfStaff: true })).toBe(true)
    })

    it('closes what would read a hidden make-up', () => {
        const features = effectiveWorkspaceFeatures({ ...FULL_ACCESS, coworkerConfig: 'hidden' })
        expect(features).toMatchObject({ computer: false, shareLinks: false, apiKeys: false, publish: true })
        expect(effectiveWorkspaceFeatures({ ...FULL_ACCESS, coworkerConfig: 'view' })).toEqual({ ...FULL_ACCESS, coworkerConfig: 'view' })
    })

    it('records the screen unless the organization turned replays off, apart from the access', () => {
        expect(sessionReplaysOf(null)).toBe(true)
        expect(sessionReplaysOf({ features: FULL_ACCESS })).toBe(true)
        const off = withOrganizationSetting({ features: FULL_ACCESS }, 'replays', false)
        expect(sessionReplaysOf(off)).toBe(false)
        expect(ownWorkspaceSettings(off)?.features).toEqual(FULL_ACCESS)
        expect(sessionReplaysOf(withOrganizationSetting(off, 'replays', null))).toBe(true)
        expect(withOrganizationSetting(withOrganizationSetting(null, 'replays', false), 'replays', null)).toBeNull()
    })
})
