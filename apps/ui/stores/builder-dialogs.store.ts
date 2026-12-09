import { create } from 'zustand'

// The creation dialogs of the board, opened from its toolbar and from the control center alike.
type BuilderDialogsState = {
    newAgentOpen: boolean
    libraryOpen: boolean
    // A template the library is asked to open on, rather than on its gallery.
    librarySlug: string | null
    newBoxOpen: boolean
    // « Save as template » of a coworker's menu, offered to the team of the organization that runs the
    // workspace: HomeContent answers whether it shows and holds the dialog, for every view at once.
    canSaveAsTemplate: boolean
    templateAgentId: string | null
    openNewAgent: () => void
    setNewAgentOpen: (open: boolean) => void
    openLibrary: (slug?: string) => void
    setLibraryOpen: (open: boolean) => void
    setNewBoxOpen: (open: boolean) => void
    setCanSaveAsTemplate: (can: boolean) => void
    openSaveAsTemplate: (agentId: string) => void
    closeSaveAsTemplate: () => void
}

export const useBuilderDialogsStore = create<BuilderDialogsState>(set => ({
    newAgentOpen: false,
    libraryOpen: false,
    librarySlug: null,
    newBoxOpen: false,
    canSaveAsTemplate: false,
    templateAgentId: null,
    openNewAgent: () => set({ newAgentOpen: true, libraryOpen: false }),
    setNewAgentOpen: newAgentOpen => set({ newAgentOpen }),
    openLibrary: slug => set({ libraryOpen: true, librarySlug: slug ?? null, newAgentOpen: false }),
    setLibraryOpen: libraryOpen => set({ libraryOpen }),
    setNewBoxOpen: newBoxOpen => set({ newBoxOpen }),
    setCanSaveAsTemplate: canSaveAsTemplate => set({ canSaveAsTemplate }),
    openSaveAsTemplate: templateAgentId => set({ templateAgentId }),
    closeSaveAsTemplate: () => set({ templateAgentId: null }),
}))
