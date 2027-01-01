import { create } from 'zustand'
import { PANEL_SETTINGS_PAGE, type AiSection, type KnowledgeBaseTab, type WorkspaceDialogPanel } from '@/lib/settings/panels'
import { useSettingsStore } from '@/stores/settings.store'
import type { Provider } from '@rerun/contracts'

// What a caller asks a dialog to land on, beyond opening it: a provider to sign back in, a table to
// browse, a provider to add. Read then cleared by the dialog it names, because the content it asks for only mounts on
// the next render — which is why it cannot be an argument.
type PanelFocus = { entryId?: string; appSlug?: string; connectionId?: string; reconnect?: boolean; addProvider?: Exclude<Provider, 'rerun'>; aiSection?: AiSection; tab?: KnowledgeBaseTab; table?: string; view?: string; page?: string; skill?: string; file?: string }

type WorkspaceSettingsState = {
    // One panel at a time: they are all modal dialogs over the same board.
    panel: WorkspaceDialogPanel | null
    focus: PanelFocus | null
    openWorkspacePanel: (panel: WorkspaceDialogPanel) => void
    openAiProviders: (section?: AiSection) => void
    openAiProvider: (connectionId: string) => void
    reconnectAiProvider: (connectionId: string) => void
    addAiProvider: (provider: Exclude<Provider, 'rerun'>) => void
    openKnowledgeBase: (tab: KnowledgeBaseTab, table?: string, view?: string) => void
    openBrainPage: (slug: string) => void
    openBrainSkill: (slug: string) => void
    openBrainFile: (path: string) => void
    openVault: (entryId?: string) => void
    // The Vault on an app of its catalog: its first account when the Vault holds one, its sign-in otherwise.
    openVaultApp: (slug: string) => void
    clearFocus: () => void
    setPanel: (panel: WorkspaceDialogPanel | null) => void
}

// The workspace's own settings (general, members, usage, API keys and webhooks, audit log) are pages of
// Settings: naming one of them opens that page instead.
function openPanel(panel: WorkspaceDialogPanel | null): Pick<WorkspaceSettingsState, 'panel' | 'focus'> {
    const page = panel && PANEL_SETTINGS_PAGE[panel]
    if (!page) return { panel, focus: null }
    useSettingsStore.getState().openSettings(page)
    return { panel: null, focus: null }
}

export const useWorkspaceSettingsStore = create<WorkspaceSettingsState>(set => ({
    panel: null,
    focus: null,
    // The menu never deep-links, so opening from it clears whatever a previous caller asked for.
    openWorkspacePanel: panel => set(openPanel(panel)),
    openAiProviders: section => set({ panel: 'ai_providers', focus: section ? { aiSection: section } : null }),
    openAiProvider: connectionId => set({ panel: 'ai_providers', focus: { connectionId } }),
    reconnectAiProvider: connectionId => set({ panel: 'ai_providers', focus: { connectionId, reconnect: true } }),
    addAiProvider: provider => set({ panel: 'ai_providers', focus: { addProvider: provider } }),
    openKnowledgeBase: (tab, table, view) => set({ panel: 'knowledge_base', focus: { tab, table, view } }),
    openBrainPage: slug => set({ panel: 'knowledge_base', focus: { tab: 'company', page: slug } }),
    openBrainSkill: slug => set({ panel: 'knowledge_base', focus: { tab: 'company', skill: slug } }),
    openBrainFile: path => set({ panel: 'knowledge_base', focus: { tab: 'files', file: path } }),
    openVault: entryId => set({ panel: 'vault', focus: entryId ? { entryId } : null }),
    openVaultApp: slug => set({ panel: 'vault', focus: { appSlug: slug } }),
    clearFocus: () => set({ focus: null }),
    setPanel: panel => set(openPanel(panel)),
}))
