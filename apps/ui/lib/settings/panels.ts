// The settings surfaces of the app, the ones that live in a dialog over the board rather than on a
// tab of a panel. Declared here rather than beside their dialogs so the stores and the foreman's
// tool belt can name one without importing the component it opens, exactly as lib/board/types.ts
// does for the tabs of the agent panel.
export const SETTINGS_PANELS = ['workspace', 'members', 'api_keys', 'ai_providers', 'knowledge_base', 'billing', 'notifications', 'shortcuts', 'delete_account'] as const

export type SettingsPanel = (typeof SETTINGS_PANELS)[number]

export const SETTINGS_PANEL_LABELS: Record<SettingsPanel, string> = {
    workspace: 'Workspace settings',
    members: 'Members',
    api_keys: 'API keys & MCP',
    ai_providers: 'AI providers',
    knowledge_base: 'Brain',
    billing: 'Billing',
    notifications: 'Notifications',
    shortcuts: 'Shortcuts',
    delete_account: 'Delete account',
}

// The ones the workspace settings store owns. The others already have a store of their own.
// The Webhooks, the Vault, the Computers, Usage and the audit log are among them, but stay out of SETTINGS_PANELS: the foreman offers every
// panel listed there, and none of them is a setting it has a reason to open.
export type WorkspaceDialogPanel = Extract<SettingsPanel, 'workspace' | 'members' | 'api_keys' | 'ai_providers' | 'knowledge_base'> | 'webhooks' | 'vault' | 'computers' | 'usage' | 'audit_log'

// The tabs of the Brain dialog: the company pages every agent reads, the changes agents propose to
// them, the links they published, the shared folder and the shared database. The panel id keeps its
// older name.
export const KNOWLEDGE_BASE_TABS = ['company', 'proposals', 'published', 'files', 'database'] as const

export type KnowledgeBaseTab = (typeof KNOWLEDGE_BASE_TABS)[number]

// The pages of Settings: the workspace's on one side, the person's on the other, each its own place
// with its own navigation. Billing is where every openBilling() of an admin lands, except in a
// workspace an organization bills, where it opens the organization's page.
const SETTINGS_PAGES = [
    'general',
    'addons',
    'privacy',
    'storage',
    'members',
    'roles',
    'billing',
    'usage',
    'api_keys',
    'webhooks',
    'coworker_notifications',
    'alerts',
    'audit_log',
    'profile',
    'invite',
    'security',
    'emails',
    'preferences',
    'this_computer',
] as const

export type SettingsPage = (typeof SETTINGS_PAGES)[number]

export type SettingsScope = 'workspace' | 'account'

const ACCOUNT_PAGES: readonly SettingsPage[] = ['profile', 'invite', 'security', 'emails', 'preferences', 'this_computer']

export const settingsScopeOf = (page: SettingsPage): SettingsScope => (ACCOUNT_PAGES.includes(page) ? 'account' : 'workspace')

export const isSettingsPage = (value: string | null | undefined): value is SettingsPage => (SETTINGS_PAGES as readonly string[]).includes(value ?? '')

// The workspace panels that are now a page of Settings rather than a dialog of their own.
export const PANEL_SETTINGS_PAGE: Partial<Record<WorkspaceDialogPanel, SettingsPage>> = {
    workspace: 'general',
    members: 'members',
    api_keys: 'api_keys',
    webhooks: 'webhooks',
    usage: 'usage',
    audit_log: 'audit_log',
}

// The sections of the AI providers dialog, in the order of its menu: the routing of models, the
// subscriptions, the API keys, and the Rerun credit at its foot.
export const AI_SECTIONS = ['models', 'plans', 'keys', 'included'] as const

export type AiSection = (typeof AI_SECTIONS)[number]
