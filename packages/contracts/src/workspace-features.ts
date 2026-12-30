import { z } from 'zod'

import { isRecord } from './record.js'

// What an organization may switch off in the workspaces it runs for its clients. `rerunTemplates` is the
// library of Rerun's own free templates, next to the ones the organization offers. A switched-off feature
// is gone for every account of the client: hidden in the app, refused by the hub. The organization's
// own team and its API key are never held back: they set up what the client does not see. A workspace
// outside any organization has every feature, always. `chiefOfStaff` is the one an organization opens
// rather than closes: closed until it gives it, and closed for its own team too where it did not.
// `credits` closes the Rerun credit itself (included models, paid data, the apps sold per call), for the
// organization's team as well: nothing of it runs in the workspace, and nothing there speaks of it.

export const WORKSPACE_FEATURES = [
    'billing',
    'credits',
    'aiProviders',
    'modelPicker',
    'inviteMembers',
    'brain',
    'vault',
    'usage',
    'auditLog',
    'createCoworkers',
    'rerunTemplates',
    'computer',
    'connectApps',
    'routines',
    'triggers',
    'chiefOfStaff',
    'shareLinks',
    'publish',
    'apiKeys',
    'webhooks',
] as const
export type WorkspaceFeature = (typeof WORKSPACE_FEATURES)[number]

// How much of a coworker's make-up (its SOUL, skills, memory, tools) the client reaches: `hidden` is
// the "use only" workspace, where people talk to coworkers they cannot open.
export const COWORKER_CONFIG_ACCESS = ['edit', 'view', 'hidden'] as const
export type CoworkerConfigAccess = (typeof COWORKER_CONFIG_ACCESS)[number]

export const WORKSPACE_FEATURE_GROUPS = {
    workspace: ['billing', 'credits', 'aiProviders', 'modelPicker', 'inviteMembers', 'brain', 'vault', 'usage', 'auditLog'],
    coworkers: ['chiefOfStaff', 'createCoworkers', 'rerunTemplates', 'computer', 'connectApps', 'routines', 'triggers'],
    sharing: ['shareLinks', 'publish', 'apiKeys', 'webhooks'],
} as const satisfies Record<string, readonly WorkspaceFeature[]>

export const workspaceFeaturesSchema = z.object({
    ...(Object.fromEntries(WORKSPACE_FEATURES.map(feature => [feature, z.boolean()])) as Record<WorkspaceFeature, z.ZodBoolean>),
    coworkerConfig: z.enum(COWORKER_CONFIG_ACCESS),
})
export type WorkspaceFeatures = z.infer<typeof workspaceFeaturesSchema>

// What an organization sets on the access of a workspace. A workspace stores it under `features` of
// `organization_settings`, next to its `models`: each part absent follows the organization on its own.
export const workspaceSettingsSchema = z.object({ features: workspaceFeaturesSchema })
export type WorkspaceSettings = z.infer<typeof workspaceSettingsSchema>

// What a client of the organization API sends. One written before `chiefOfStaff`, `triggers` or
// `credits` leaves them out, and each keeps what it has rather than being turned off by a call that never named it.
export const workspaceSettingsInputSchema = z.object({ features: workspaceFeaturesSchema.extend({ chiefOfStaff: z.boolean().optional(), triggers: z.boolean().optional(), credits: z.boolean().optional() }) })
export type WorkspaceSettingsInput = z.infer<typeof workspaceSettingsInputSchema>

export function withUnsentFeaturesOf(input: WorkspaceSettingsInput, current: WorkspaceSettings): WorkspaceSettings {
    const { chiefOfStaff = current.features.chiefOfStaff, triggers = current.features.triggers, credits = current.features.credits } = input.features
    return { features: { ...input.features, chiefOfStaff, triggers, credits } }
}

export const FULL_ACCESS: WorkspaceFeatures = {
    ...(Object.fromEntries(WORKSPACE_FEATURES.map(feature => [feature, true])) as Record<WorkspaceFeature, boolean>),
    coworkerConfig: 'edit',
}

// Shortcuts of the console: they fill the boxes at once, nothing stores which one was used. None closes
// the credits: that stops the included models, a choice of its own rather than a level of access.
export const WORKSPACE_ACCESS_PRESETS = {
    full: FULL_ACCESS,
    standard: { ...FULL_ACCESS, billing: false, aiProviders: false, apiKeys: false, webhooks: false },
    useOnly: {
        ...(Object.fromEntries(WORKSPACE_FEATURES.map(feature => [feature, false])) as Record<WorkspaceFeature, boolean>),
        credits: true,
        coworkerConfig: 'hidden',
    },
} as const satisfies Record<string, WorkspaceFeatures>
export type WorkspaceAccessPreset = keyof typeof WORKSPACE_ACCESS_PRESETS

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = { features: { ...FULL_ACCESS, chiefOfStaff: false } }

// The organization's own team keeps every feature but a Chief of Staff the workspace was not given, and
// credits that are closed there.
export const organizationStaffFeatures = ({ chiefOfStaff, credits }: Pick<WorkspaceFeatures, 'chiefOfStaff' | 'credits'>): WorkspaceFeatures => ({ ...FULL_ACCESS, chiefOfStaff, credits })

// With the make-up hidden, these would read it anyway: the terminal and the files open the SOUL, a
// share link or an API key exports it.
export const FEATURES_HIDDEN_WITH_COWORKER_CONFIG = ['computer', 'shareLinks', 'apiKeys'] as const satisfies readonly WorkspaceFeature[]

export function effectiveWorkspaceFeatures(features: WorkspaceFeatures): WorkspaceFeatures {
    if (features.coworkerConfig !== 'hidden') return features
    return { ...features, ...Object.fromEntries(FEATURES_HIDDEN_WITH_COWORKER_CONFIG.map(feature => [feature, false])) }
}

// A stored value is read leniently: a feature added after it was written takes the default, so an
// agency's workspaces never lose a feature they had because the list grew.
export function readWorkspaceSettings(stored: unknown, fallback: WorkspaceSettings = DEFAULT_WORKSPACE_SETTINGS): WorkspaceSettings {
    const features = isRecord(stored) ? stored.features : null
    if (!isRecord(features)) return fallback
    const merged = { ...fallback.features }
    for (const feature of WORKSPACE_FEATURES) if (typeof features[feature] === 'boolean') merged[feature] = features[feature]
    // Incoming webhooks were part of Routines until they had a switch of their own: what was closed then stays closed.
    if (typeof features.triggers !== 'boolean' && typeof features.routines === 'boolean') merged.triggers = features.routines
    const coworkerConfig = COWORKER_CONFIG_ACCESS.find(access => access === features.coworkerConfig)
    if (coworkerConfig) merged.coworkerConfig = coworkerConfig
    return { features: merged }
}

// The access a workspace has of its own, null while it follows its organization's defaults.
export function ownWorkspaceSettings(stored: unknown): WorkspaceSettings | null {
    return isRecord(stored) && isRecord(stored.features) ? readWorkspaceSettings(stored) : null
}

// `organization_settings` with one part set, or taken away (null) so it follows the organization again.
// Null when nothing of its own is left.
export function withOrganizationSetting(stored: unknown, part: 'features' | 'models' | 'replays', value: unknown): Record<string, unknown> | null {
    const next: Record<string, unknown> = { ...(isRecord(stored) ? stored : {}) }
    if (value === null) delete next[part]
    else next[part] = value
    return Object.keys(next).length ? next : null
}

// Whether PostHog records the screen of a workspace. An organization may turn it off for one of its
// workspaces (`replays: false`); its events and errors are still captured, they are what keeps it debuggable.
export function sessionReplaysOf(stored: unknown): boolean {
    return !(isRecord(stored) && stored.replays === false)
}

// On <html>, for what runs before React: nothing measured on this page at all (a page published by a
// coworker, read by whoever the link reaches).
export const ANALYTICS_OFF_ATTRIBUTE = 'data-analytics-off'
// On <html>, for what runs before React: no session replay on this page.
export const SESSION_REPLAY_OFF_ATTRIBUTE = 'data-no-replay'
// On <html>: the workspace the page was drawn for, whose answer the attribute above gives. A tab in
// another workspace asks for its own.
export const SESSION_REPLAY_WORKSPACE_ATTRIBUTE = 'data-replay-workspace'
