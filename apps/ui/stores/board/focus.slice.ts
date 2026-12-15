import type { AgentFocusTab, InteractionMode } from '@/lib/board/types'
import type { BoardSlice } from './shared'

// What a coworker's menu on the board asks its panel to show: a new conversation, or its card.
type AgentSurface = 'newThread' | 'card'

// What the board points at: the coworker or the Box selected, the tab or the item a panel must open
// on, and where the camera goes.
export type WorkspacePageKey = 'planner' | 'notes' | 'map'

export type AgentFocusSlice = {
    // Keep the last conversation mounted under a workspace page. Opening any conversation takes its place.
    workspacePage: WorkspacePageKey | null
    setWorkspacePage: (page: WorkspacePageKey | null) => void
    mode: InteractionMode
    selectedAgentId: string | null
    agentFocusRequest: { agentId: string; tab: AgentFocusTab } | { agentId: string; surface: AgentSurface } | null
    agentFileFocus: { agentId: string; path: string } | null
    agentDataFocus: { agentId: string; table: string; view?: string } | null
    agentSkillFocus: { agentId: string; slug: string } | null
    agentScheduleFocus: { agentId: string; slug: string } | null
    agentTriggerFocus: { agentId: string; slug: string } | null
    justPlacedAgentId: string | null
    // Which rectangle is lit on the board. A Box has no panel of its own: what it holds, the whole
    // workspace holds, and that lives in the dialogs of the workspace menu.
    selectedSpaceId: string | null
    pendingSelectAgentId: string | null
    recenterSignal: number
    cameraFocus: { agentId: string; nonce: number } | null

    selectAgent: (id: string | null) => void
    openAgentChat: (id: string) => void
    openAgentFile: (agentId: string, path: string) => void
    clearAgentFileFocus: () => void
    openAgentData: (agentId: string, table: string, view?: string) => void
    clearAgentDataFocus: () => void
    openAgentSkill: (agentId: string, slug: string) => void
    clearAgentSkillFocus: () => void
    openAgentSchedule: (agentId: string, slug: string) => void
    clearAgentScheduleFocus: () => void
    openAgentTrigger: (agentId: string, slug: string) => void
    clearAgentTriggerFocus: () => void
    openAgentTab: (id: string, tab: AgentFocusTab) => void
    openAgentSurface: (id: string, surface: AgentSurface) => void
    selectAgentWhenReady: (id: string) => void
    clearAgentFocus: () => void
    selectSpace: (id: string | null) => void
    recenterBoard: () => void
    // Selects the coworker (on a given tab when asked) and centres the camera on its tile.
    focusAgentOnBoard: (id: string, tab?: AgentFocusTab) => void
    setMode: (mode: InteractionMode) => void
}

export const agentFocusInitialState = {
    mode: 'select' as InteractionMode,
    workspacePage: null,
    selectedAgentId: null,
    agentFocusRequest: null,
    agentFileFocus: null as { agentId: string; path: string } | null,
    agentDataFocus: null as { agentId: string; table: string; view?: string } | null,
    agentSkillFocus: null as { agentId: string; slug: string } | null,
    agentScheduleFocus: null as { agentId: string; slug: string } | null,
    agentTriggerFocus: null as { agentId: string; slug: string } | null,
    justPlacedAgentId: null,
    selectedSpaceId: null,
    pendingSelectAgentId: null as string | null,
}

export const createAgentFocusSlice: BoardSlice<AgentFocusSlice> = (set, get) => ({
    ...agentFocusInitialState,
    // Outside the initial state on purpose: a counter reset() brought back to 0 would read as a new
    // order on the grid's side, which only compares values.
    recenterSignal: 0,
    cameraFocus: null,

    setWorkspacePage: workspacePage => set({ workspacePage }),
    selectAgent: id => {
        set(state => ({
            workspacePage: null,
            selectedAgentId: id,
            agentFileFocus: state.agentFileFocus?.agentId === id ? state.agentFileFocus : null,
            agentDataFocus: state.agentDataFocus?.agentId === id ? state.agentDataFocus : null,
            agentSkillFocus: state.agentSkillFocus?.agentId === id ? state.agentSkillFocus : null,
            agentScheduleFocus: state.agentScheduleFocus?.agentId === id ? state.agentScheduleFocus : null,
            agentTriggerFocus: state.agentTriggerFocus?.agentId === id ? state.agentTriggerFocus : null,
        }))
    },

    // Selects a coworker and leaves a transient signal so its panel opens on the tab asked for,
    // whatever tab is active (read and cleared by AgentPanel).
    openAgentChat: id => {
        get().openAgentTab(id, 'chat')
    },

    openAgentTab: (id, tab) => {
        set({ workspacePage: null, selectedAgentId: id, selectedSpaceId: null, agentFocusRequest: { agentId: id, tab }, agentFileFocus: null, agentDataFocus: null, agentSkillFocus: null, agentScheduleFocus: null, agentTriggerFocus: null })
    },

    openAgentSurface: (id, surface) => {
        set({ workspacePage: null, selectedAgentId: id, selectedSpaceId: null, agentFocusRequest: { agentId: id, surface }, agentFileFocus: null, agentDataFocus: null, agentSkillFocus: null, agentScheduleFocus: null, agentTriggerFocus: null })
    },

    // File links in chat address the engine's absolute filesystem. The renderer strips that
    // prefix and sends the app-level agent id here, so the Files tab can use its authenticated
    // server actions rather than exposing an engine path to the browser.
    openAgentFile: (agentId, path) => {
        set({ workspacePage: null, selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: null, agentDataFocus: null, agentSkillFocus: null, agentScheduleFocus: null, agentTriggerFocus: null, agentFileFocus: { agentId, path } })
    },

    // Where a table card in chat leads. Same contract as openAgentFile: the panel owns its tabs, so
    // this is the transient signal asking it to land on the Database tab, on that table.
    openAgentData: (agentId, table, view) => {
        set({ workspacePage: null, selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: null, agentFileFocus: null, agentSkillFocus: null, agentScheduleFocus: null, agentTriggerFocus: null, agentDataFocus: { agentId, table, view } })
    },

    // Where the View of an applied skill proposal leads. The tab still travels through
    // agentFocusRequest, so this only carries which skill the list must drill into.
    openAgentSkill: (agentId, slug) => {
        set({ workspacePage: null, selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: { agentId, tab: 'skills' }, agentFileFocus: null, agentDataFocus: null, agentScheduleFocus: null, agentTriggerFocus: null, agentSkillFocus: { agentId, slug } })
    },

    // Same contract as openAgentSkill, for the editor of one routine in the Scheduled tab.
    openAgentSchedule: (agentId, slug) => {
        set({ workspacePage: null, selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: { agentId, tab: 'scheduled' }, agentFileFocus: null, agentDataFocus: null, agentSkillFocus: null, agentTriggerFocus: null, agentScheduleFocus: { agentId, slug } })
    },

    // Same contract, for the editor of one webhook in the Triggers tab.
    openAgentTrigger: (agentId, slug) => {
        set({ workspacePage: null, selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: { agentId, tab: 'triggers' }, agentFileFocus: null, agentDataFocus: null, agentSkillFocus: null, agentScheduleFocus: null, agentTriggerFocus: { agentId, slug } })
    },

    // A template install answers with the ids created on the server, but the tiles only arrive
    // through realtime: selecting at once would open the panel on a coworker the store does not know
    // yet. The id is parked and the realtime insert reads it.
    selectAgentWhenReady: id => {
        if (get().agents.some(a => a.id === id)) {
            get().openAgentChat(id)
            return
        }
        set({ pendingSelectAgentId: id })
    },

    clearAgentFocus: () => {
        set({ agentFocusRequest: null })
    },

    clearAgentFileFocus: () => {
        set({ agentFileFocus: null })
    },

    clearAgentDataFocus: () => {
        set({ agentDataFocus: null })
    },

    clearAgentSkillFocus: () => {
        set({ agentSkillFocus: null })
    },

    clearAgentScheduleFocus: () => {
        set({ agentScheduleFocus: null })
    },

    clearAgentTriggerFocus: () => {
        set({ agentTriggerFocus: null })
    },

    selectSpace: id => {
        set({ selectedSpaceId: id })
    },

    setMode: mode => {
        set({ mode, selectedSpaceId: null })
    },

    recenterBoard: () => {
        set(state => ({ recenterSignal: state.recenterSignal + 1 }))
    },

    focusAgentOnBoard: (id, tab) => {
        if (tab) get().openAgentTab(id, tab)
        else get().selectAgent(id)
        set(state => ({ cameraFocus: { agentId: id, nonce: (state.cameraFocus?.nonce ?? 0) + 1 } }))
    },
})
