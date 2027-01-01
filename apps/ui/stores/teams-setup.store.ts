import { create } from 'zustand'

// Microsoft answers in another tab, or in the admin's own browser: the page asks the hub until it did.
export type TeamsAsked = 'signIn' | 'admin'

// Out of the page: the settings draw it anew when the window crosses a width, or when they are closed and opened again.
type TeamsSetupState = {
    asked: Record<number, TeamsAsked | undefined>
    joining: string[]
    setAsked: (workspaceId: number, asked: TeamsAsked | undefined) => void
    setJoining: (coworkerId: string, joining: boolean) => void
}

export const useTeamsSetupStore = create<TeamsSetupState>(set => ({
    asked: {},
    joining: [],
    setAsked: (workspaceId, asked) => set(state => ({ asked: { ...state.asked, [workspaceId]: asked } })),
    setJoining: (coworkerId, joining) => set(state => ({ joining: joining ? [...state.joining, coworkerId] : state.joining.filter(id => id !== coworkerId) })),
}))
