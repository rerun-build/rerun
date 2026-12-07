import { z } from 'zod'

import { isRecord } from './record.js'

// What an organization may switch off in the workspaces it runs for its clients. `rerunTemplates` is the
// library of Rerun's own free templates, next to the ones the organization offers. A switched-off feature
// is gone for every account of the client: hidden in the app, refused by the hub. The organization's
// own team and its API key are never held back: they set up what the client does not see. A workspace
// outside any organization has every feature, always.

export const WORKSPACE_FEATURES = [
    'billing',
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
    workspace: ['billing', 'aiProviders', 'modelPicker', 'inviteMembers', 'brain', 'vault', 'usage', 'auditLog'],
    coworkers: ['createCoworkers', 'rerunTemplates', 'computer', 'connectApps', 'routines'],
    sharing: ['shareLinks', 'publish', 'apiKeys', 'webhooks'],
} as const satisfies Record<string, readonly WorkspaceFeature[]>

export const workspaceFeaturesSchema = z.object({
    ...(Object.fromEntries(WORKSPACE_FEATURES.map(feature => [feature, z.boolean()])) as Record<WorkspaceFeature, z.ZodBoolean>),
    coworkerConfig: z.enum(COWORKER_CONFIG_ACCESS),
})
export type WorkspaceFeatures = z.infer<typeof workspaceFeaturesSchema>

// One schema for everything an organization sets on a workspace; the models join it later.
export const workspaceSettingsSchema = z.object({ features: workspaceFeaturesSchema })
export type WorkspaceSettings = z.infer<typeof workspaceSettingsSchema>

export const FULL_ACCESS: WorkspaceFeatures = {
    ...(Object.fromEntries(WORKSPACE_FEATURES.map(feature => [feature, true])) as Record<WorkspaceFeature, boolean>),
    coworkerConfig: 'edit',
}

// Shortcuts of the console: they fill the boxes at once, nothing stores which one was used.
export const WORKSPACE_ACCESS_PRESETS = {
    full: FULL_ACCESS,
    standard: { ...FULL_ACCESS, billing: false, aiProviders: false, apiKeys: false, webhooks: false },
    useOnly: {
        ...(Object.fromEntries(WORKSPACE_FEATURES.map(feature => [feature, false])) as Record<WorkspaceFeature, boolean>),
        coworkerConfig: 'hidden',
    },
} as const satisfies Record<string, WorkspaceFeatures>
export type WorkspaceAccessPreset = keyof typeof WORKSPACE_ACCESS_PRESETS

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = { features: FULL_ACCESS }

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
    const coworkerConfig = COWORKER_CONFIG_ACCESS.find(access => access === features.coworkerConfig)
    if (coworkerConfig) merged.coworkerConfig = coworkerConfig
    return { features: merged }
}
