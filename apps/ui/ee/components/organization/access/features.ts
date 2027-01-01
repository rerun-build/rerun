import { FEATURES_HIDDEN_WITH_COWORKER_CONFIG, WORKSPACE_ACCESS_PRESETS, WORKSPACE_FEATURES, type CoworkerConfigAccess, type WorkspaceAccessPreset, type WorkspaceFeature, type WorkspaceFeatures } from '@rerun/contracts'
import type { ComponentType } from 'react'

import { ActivityIcon, BlocksIcon, BrainIcon, BriefcaseIcon, CalendarClockIcon, CodeIcon, CoinsIcon, CpuIcon, CreditCardIcon, GlobeIcon, KeyIcon, Library, LinkIcon, LockIcon, MonitorIcon, ScrollTextIcon, SendIcon, UserPlus, UsersIcon, WebhookIcon } from '@/lib/icons'

export const FEATURE_ICONS: Record<WorkspaceFeature, ComponentType<{ className?: string }>> = {
    billing: CreditCardIcon,
    credits: CoinsIcon,
    aiProviders: KeyIcon,
    modelPicker: CpuIcon,
    inviteMembers: UserPlus,
    brain: BrainIcon,
    vault: LockIcon,
    usage: ActivityIcon,
    auditLog: ScrollTextIcon,
    chiefOfStaff: BriefcaseIcon,
    createCoworkers: UsersIcon,
    rerunTemplates: Library,
    computer: MonitorIcon,
    connectApps: BlocksIcon,
    routines: CalendarClockIcon,
    triggers: WebhookIcon,
    shareLinks: LinkIcon,
    publish: GlobeIcon,
    apiKeys: CodeIcon,
    webhooks: SendIcon,
}

// From the least a client may do to the most.
export const PRESET_SCALE = ['useOnly', 'standard', 'full'] as const satisfies readonly WorkspaceAccessPreset[]

const LOCKED_BY_CONFIG = new Set<WorkspaceFeature>(FEATURES_HIDDEN_WITH_COWORKER_CONFIG)

// A starting point leaves the Chief of Staff and the credits as they are: each is a choice of its own, not a level of access.
export const withPreset = (preset: WorkspaceAccessPreset, { chiefOfStaff, credits }: WorkspaceFeatures): WorkspaceFeatures => ({ ...WORKSPACE_ACCESS_PRESETS[preset], chiefOfStaff, credits })

export const sameFeatures = (a: WorkspaceFeatures, b: WorkspaceFeatures) => a.coworkerConfig === b.coworkerConfig && WORKSPACE_FEATURES.every(feature => a[feature] === b[feature])

export function presetOf(features: WorkspaceFeatures): WorkspaceAccessPreset | null {
    return PRESET_SCALE.find(preset => sameFeatures(withPreset(preset, features), features)) ?? null
}

export const isLocked = (features: WorkspaceFeatures, feature: WorkspaceFeature) => features.coworkerConfig === 'hidden' && LOCKED_BY_CONFIG.has(feature)

export const isOn = (features: WorkspaceFeatures, feature: WorkspaceFeature) => features[feature] && !isLocked(features, feature)

export function withCoworkerConfig(features: WorkspaceFeatures, coworkerConfig: CoworkerConfigAccess): WorkspaceFeatures {
    const next = { ...features, coworkerConfig }
    if (coworkerConfig === 'hidden') for (const feature of LOCKED_BY_CONFIG) next[feature] = false
    return next
}

type AccessPart = WorkspaceFeature | 'coworkerConfig'

// What clients on `current` would no longer have on `next`.
export function lostParts(next: WorkspaceFeatures, current: WorkspaceFeatures[]): AccessPart[] {
    const lost: AccessPart[] = WORKSPACE_FEATURES.filter(feature => !isOn(next, feature) && current.some(features => isOn(features, feature)))
    if (next.coworkerConfig === 'hidden' && current.some(features => features.coworkerConfig !== 'hidden')) lost.push('coworkerConfig')
    return lost
}
