import type { Capability } from './types'

type CapabilityThemeId = 'files' | 'web' | 'computer' | 'automation' | 'team' | 'knowledge' | 'media' | 'chat' | 'other'

const THEMES: readonly { id: CapabilityThemeId; families: readonly string[] }[] = [
    { id: 'files', families: ['filesystem', 'shared', 'db', 'sharedDb'] },
    { id: 'web', families: ['web', 'browser', 'logins', 'hub', 'paidData'] },
    { id: 'computer', families: ['shell', 'computer', 'remoteComputers'] },
    { id: 'automation', families: ['schedule', 'trigger'] },
    { id: 'team', families: ['callAgent', 'team', 'delegate', 'createAgent'] },
    { id: 'knowledge', families: ['memory', 'brain', 'skills', 'self'] },
    { id: 'media', families: ['vision', 'sound'] },
    { id: 'chat', families: ['askUser', 'requestApproval', 'requestSecret', 'notify', 'suggestService', 'cards', 'quickReplies', 'aiProviders'] },
]

// What spends money or can do damage: its line says so in place of what it is for.
export const CAPABILITY_WEIGHTS = {
    paidData: 'paid',
    shell: 'risky',
    computer: 'risky',
    remoteComputers: 'risky',
    trigger: 'risky',
    createAgent: 'risky',
    logins: 'risky',
    self: 'risky',
} as const satisfies Record<string, 'paid' | 'risky'>

export type WeightyCapability = keyof typeof CAPABILITY_WEIGHTS

export function isWeighty(id: string): id is WeightyCapability {
    return Object.hasOwn(CAPABILITY_WEIGHTS, id)
}

// The capabilities under their theme, in the order of the theme. One a newer engine added and this app
// does not know yet lands under `other` rather than nowhere.
export function byTheme(capabilities: readonly Capability[]): { id: CapabilityThemeId; capabilities: Capability[] }[] {
    const known = new Set(THEMES.flatMap(theme => theme.families))
    const themes = THEMES.map(({ id, families }) => ({ id, capabilities: families.flatMap(family => capabilities.filter(capability => capability.id === family)) }))
    const other = { id: 'other' as const, capabilities: capabilities.filter(capability => !known.has(capability.id)) }
    return [...themes, other].filter(theme => theme.capabilities.length > 0)
}
