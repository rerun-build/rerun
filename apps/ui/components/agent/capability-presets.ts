import { READ_ONLY_OFF_TOOLS, TOOL_KEYS, agentKindOfEngineId, agentKindPolicy, type AgentConfig, type ToolKey } from '@rerun/contracts'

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

/**
 * The preset the capabilities match, `null` when they were set one by one. Read only is the engine's
 * own setting: the families it keeps may be narrowed further and it stays read only.
 */
export function matchingPreset(switches: readonly CapabilitySwitch[], locked: (family: string) => boolean, readOnly: boolean): CapabilityPreset | null {
    if (readOnly) return 'readOnly'
    const free = switches.filter(entry => !locked(entry.family))
    return (['full', 'chatOnly'] as const).find(preset => free.every(entry => !setByPreset(preset, entry.family) || (preset === 'full' && SET_ON_ADDONS.includes(entry.family)) || !!entry.enabled === !offInPreset(preset, entry.family))) ?? null
}

// Every switch of a coworker's config, the families the engine does not show included, so the card
// reads the same preset as the panel that wrote them.
export function switchesOf(config: Pick<AgentConfig, 'tools' | 'selfImprovement'>): CapabilitySwitch[] {
    return [...TOOL_KEYS.map(family => ({ family, enabled: config.tools[family] })), { family: 'self', enabled: config.selfImprovement.enabled }]
}

// The patch a preset writes: every switch its kind does not lock, and the engine's read-only setting.
export function presetPatch(preset: CapabilityPreset, locked: (family: string) => boolean): { tools: Record<string, boolean>; selfImprovement?: { enabled: boolean }; readOnly: boolean } {
    const tools = Object.fromEntries(TOOL_KEYS.filter(family => !locked(family) && setByPreset(preset, family)).map(family => [family, !offInPreset(preset, family)]))
    return { tools, ...(locked('self') ? {} : { selfImprovement: { enabled: !offInPreset(preset, 'self') } }), readOnly: preset === 'readOnly' }
}
