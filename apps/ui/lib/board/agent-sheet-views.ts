import type { AgentFocusTab } from '@/lib/board/types'

// The screens the coworker card opens in place of the thread. Each one gathers the panel tabs a
// user goes to for the same question; the first tab is the one the screen opens on.
export const AGENT_SHEET_VIEWS = {
    apps: ['services', 'mcp'],
    skills: ['skills'],
    knowledge: ['memories'],
    files: ['files', 'published'],
    data: ['data'],
    routines: ['scheduled', 'triggers'],
    activity: ['monitoring', 'logs'],
    settings: ['settings', 'tools'],
} as const satisfies Record<string, readonly AgentFocusTab[]>

export type AgentSheetView = keyof typeof AGENT_SHEET_VIEWS

// A tab that lives on one of those screens. `chat` is the thread itself and `actions` its list of
// conversations filtered on what waits for the user, so neither is a screen.
export type AgentViewTab = (typeof AGENT_SHEET_VIEWS)[AgentSheetView][number]

const VIEW_OF_TAB = Object.fromEntries((Object.entries(AGENT_SHEET_VIEWS) as [AgentSheetView, readonly AgentViewTab[]][]).flatMap(([view, tabs]) => tabs.map(tab => [tab, view]))) as Record<AgentViewTab, AgentSheetView>

export function isAgentViewTab(tab: AgentFocusTab): tab is AgentViewTab {
    return tab in VIEW_OF_TAB
}

export function agentSheetViewOf(tab: AgentViewTab): AgentSheetView {
    return VIEW_OF_TAB[tab]
}
