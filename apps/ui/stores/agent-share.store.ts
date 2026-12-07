import { create } from 'zustand'
import type { AgentSharePreview } from '@rerun/contracts'

// The card of an agent received by link (`?share=<token>`). Same role as template-flow.store: it
// lives in a store because the board must know an install journey holds the screen, otherwise it
// opens its library or its recruiting wizard on top.
//
// Not persisted: what must survive a Google or Stripe round trip is parked in onboarding.store, not
// here.
type AgentShareFlowState = {
    // Set as soon as the param is read, even before the fetch: without it the library's auto-open
    // rushes into the time of the request.
    token: string | null
    preview: AgentSharePreview | null
    openLink: (token: string) => void
    resolveLink: (preview: AgentSharePreview) => void
    closeLink: () => void
}

export const useAgentShareStore = create<AgentShareFlowState>()(set => ({
    token: null,
    preview: null,
    openLink: token => set(state => ({ token, preview: state.token === token ? state.preview : null })),
    resolveLink: preview => set({ preview }),
    closeLink: () => set({ token: null, preview: null }),
}))

export function isAgentShareFlowBusy(state: Pick<AgentShareFlowState, 'token'>): boolean {
    return !!state.token
}
