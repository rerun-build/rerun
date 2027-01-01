import type { ConsoleSection } from '@/ee/components/organization/types'

export const CONSOLE_HOME = '/organization'

// The sections that have a page. The console shows these and no other.
export const CONSOLE_SECTIONS: Partial<Record<ConsoleSection, string>> = { workspaces: `${CONSOLE_HOME}/workspaces`, templates: `${CONSOLE_HOME}/templates`, roles: `${CONSOLE_HOME}/roles`, access: `${CONSOLE_HOME}/access`, models: `${CONSOLE_HOME}/models`, credit: `${CONSOLE_HOME}/credit`, team: `${CONSOLE_HOME}/team`, brand: `${CONSOLE_HOME}/brand`, apps: `${CONSOLE_HOME}/apps`, domains: `${CONSOLE_HOME}/domains`, api: `${CONSOLE_HOME}/api`, billing: `${CONSOLE_HOME}/billing`, expert: `${CONSOLE_HOME}/expert` }

export const CONSOLE_NEW_WORKSPACE = `${CONSOLE_HOME}/workspaces/new`
// The checkout of the first client, back from the bank of its card.
export const CONSOLE_CHECKOUT_PARAM = 'checkout'
export const CONSOLE_BRAND_THEME = `${CONSOLE_HOME}/brand/theme`

// Where the sign-up leads: what is left to do before the first client.
export const CONSOLE_GETTING_STARTED = `${CONSOLE_HOME}/getting-started`

// An agency's own sign-up, outside the console: whoever opens it has no organization yet.
export const START_PATH = `${CONSOLE_HOME}/start`
export const START_DONE_PATH = `${START_PATH}/done`

export const consoleRolePath = (roleId: string) => `${CONSOLE_HOME}/roles/${roleId}`

export const consoleWorkspacePath = (workspaceId: number) => `${CONSOLE_HOME}/workspaces/${workspaceId}`

// A page that belongs to none of the others is one of a workspace. Getting started is no section: its card is over them.
export function consoleSectionOf(pathname: string): ConsoleSection | null {
    if (pathname === CONSOLE_GETTING_STARTED) return null
    const section = pathname.slice(CONSOLE_HOME.length).split('/')[1]
    return section && section in CONSOLE_SECTIONS ? (section as ConsoleSection) : 'workspaces'
}

export function consoleWorkspaceIdOf(pathname: string): number | null {
    const id = pathname.startsWith(`${CONSOLE_HOME}/workspaces/`) ? Number(pathname.split('/')[3]) : NaN
    return Number.isSafeInteger(id) ? id : null
}

export const PREVIEW_SURFACES = ['app', 'auth', 'components', 'dialog', 'phone'] as const
export type PreviewSurface = (typeof PREVIEW_SURFACES)[number]
export type PreviewTheme = 'light' | 'dark'

export const consolePreviewPath = (surface: PreviewSurface, theme: PreviewTheme) => `${CONSOLE_HOME}/preview/${surface}?theme=${theme}`
