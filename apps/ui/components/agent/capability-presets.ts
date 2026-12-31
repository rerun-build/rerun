import { READ_ONLY_OFF_TOOLS, TOOL_KEYS, agentKindOfEngineId, agentKindPolicy, type AgentConfig, type ToolKey } from '@rerun/contracts'

import type { EngineAgentConfigPatch } from '@/lib/engine/types'

export type CapabilityPreset = 'full' | 'readOnly' | 'chatOnly'

export const CAPABILITY_PRESETS: readonly CapabilityPreset[] = ['full', 'readOnly', 'chatOnly']

// A capability as the panel shows it: a family of tools, or `self`, switched through `selfImprovement`.
type CapabilitySwitch = { family: string; enabled?: boolean }

// What its kind keeps on whatever a person says: its learning settings are the engine's when its soul
// is, and the capabilities its kind locks.
export function capabilityLockedBy(agentId: string): (family: string) => boolean {
    const policy = agentKindPolicy(agentKindOfEngineId(agentId))
    return family => (family === 'self' ? !policy.soulEditable : policy.lockedTools.includes(family as ToolKey))
}

// The engine owns the settings of a kind whose soul it owns (the Chief of Staff), read only included.
export function readOnlyOfferedTo(agentId: string): boolean {
    return agentKindPolicy(agentKindOfEngineId(agentId)).soulEditable
}

// What a coworker that only answers in the conversation keeps.
const CHAT_ONLY_KEEP = ['memory', 'skills', 'brain', 'askUser', 'quickReplies', 'cards', 'requestApproval', 'requestSecret', 'notify', 'aiProviders', 'team']

// Off by default and only ever switched on by a person: Full access leaves it as it is.
const SWITCHED_ON_BY_HAND = ['createAgent']

function setByPreset(preset: CapabilityPreset, family: string): boolean {
    return !(preset === 'full' && SWITCHED_ON_BY_HAND.includes(family))
}

// Switched on Settings › Add-ons rather than with the capabilities. A preset still sets it, and a
// coworker kept out of calls there has full access all the same.
export const SET_ON_ADDONS: readonly string[] = ['meetings']

// Kept by read only, but only to read.
export const READ_ONLY_NARROWED = ['filesystem', 'shared']

function offInPreset(preset: CapabilityPreset, family: string): boolean {
    if (preset === 'readOnly') return (READ_ONLY_OFF_TOOLS as readonly string[]).includes(family)
    if (preset === 'chatOnly') return !CHAT_ONLY_KEEP.includes(family)
    return false
}

// Turning one of these on is leaving read only.
export function leavesReadOnly(family: string, enabled: boolean): boolean {
    return enabled && offInPreset('readOnly', family)
}

// What a capability can be set to once it is on, as a new coworker has it.
const CAPABILITY_SETTING_DEFAULTS = {
    browser: { browserAllowedSites: [], browserKeepConsentBanners: false, browserFreshSession: false },
    paidData: { paidDataAlwaysAllow: false },
    skills: { skillWriting: true },
    self: { selfImprovement: { allowToolInstall: true, allowSoulEdit: true, autoMemory: true } },
} satisfies Record<string, EngineAgentConfigPatch>

type CapabilityConfig = Pick<AgentConfig, 'readOnly' | 'selfImprovement' | 'browserAllowedSites' | 'browserKeepConsentBanners' | 'browserFreshSession' | 'paidDataAlwaysAllow' | 'skillWriting'>

const SETTINGS_AT_DEFAULT: Record<keyof typeof CAPABILITY_SETTING_DEFAULTS, (config: CapabilityConfig) => boolean> = {
    browser: config => config.browserAllowedSites.length === 0 && !config.browserKeepConsentBanners && !config.browserFreshSession,
    paidData: config => !config.paidDataAlwaysAllow,
    skills: config => config.skillWriting,
    self: ({ selfImprovement }) => selfImprovement.allowToolInstall && selfImprovement.allowSoulEdit && selfImprovement.autoMemory,
}

// The families whose settings a preset answers for: those it leaves on, and the kind does not lock.
function familiesSetBy(preset: CapabilityPreset, locked: (family: string) => boolean) {
    const families = Object.keys(CAPABILITY_SETTING_DEFAULTS) as (keyof typeof CAPABILITY_SETTING_DEFAULTS)[]
    return families.filter(family => !locked(family) && !offInPreset(preset, family))
}

/**
 * The preset the capabilities match, `null` when a switch or a setting was moved away from it. Read
 * only is the engine's own setting: what it keeps may be narrowed further and it stays read only.
 */
export function matchingPreset(switches: readonly CapabilitySwitch[], locked: (family: string) => boolean, config: CapabilityConfig): CapabilityPreset | null {
    if (config.readOnly) return 'readOnly'
    const free = switches.filter(entry => !locked(entry.family))
    const shown = new Set(free.map(entry => entry.family))
    const switched = (preset: CapabilityPreset) => free.every(entry => !setByPreset(preset, entry.family) || (preset === 'full' && SET_ON_ADDONS.includes(entry.family)) || !!entry.enabled === !offInPreset(preset, entry.family))
    const untouched = (preset: CapabilityPreset) => familiesSetBy(preset, locked).every(family => !shown.has(family) || SETTINGS_AT_DEFAULT[family](config))
    return (['full', 'chatOnly'] as const).find(preset => switched(preset) && untouched(preset)) ?? null
}

// Every switch of a coworker's config, the families the engine does not show included, so the card
// reads the same preset as the panel that wrote them.
export function switchesOf(config: Pick<AgentConfig, 'tools' | 'selfImprovement'>): CapabilitySwitch[] {
    return [...TOOL_KEYS.map(family => ({ family, enabled: config.tools[family] })), { family: 'self', enabled: config.selfImprovement.enabled }]
}

export type CapabilityPresetPatch = Pick<EngineAgentConfigPatch, 'selfImprovement' | 'browserAllowedSites' | 'browserKeepConsentBanners' | 'browserFreshSession' | 'paidDataAlwaysAllow' | 'skillWriting' | 'readOnly'> & { tools: Record<string, boolean> }

// The patch a preset writes: every switch its kind does not lock, the engine's read-only setting, and
// the settings of what it leaves on, back to their default. Read only keeps them: putting back the
// default of a list of sites would open what a person had closed. A kind whose soul the engine owns
// refuses a patch that names its learning or its read-only setting, whatever the value.
export function presetPatch(preset: CapabilityPreset, locked: (family: string) => boolean): CapabilityPresetPatch {
    const tools = Object.fromEntries(TOOL_KEYS.filter(family => !locked(family) && setByPreset(preset, family)).map(family => [family, !offInPreset(preset, family)]))
    const { selfImprovement, ...settings }: EngineAgentConfigPatch = preset === 'readOnly' ? {} : Object.assign({}, ...familiesSetBy(preset, locked).map(family => CAPABILITY_SETTING_DEFAULTS[family]))
    const engineOwned = locked('self') ? {} : { selfImprovement: { ...selfImprovement, enabled: !offInPreset(preset, 'self') }, readOnly: preset === 'readOnly' }
    return { ...settings, tools, ...engineOwned }
}
