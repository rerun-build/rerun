import { create } from 'zustand'

import type { CapabilityPreset } from '@/components/agent/capability-presets'

type AgentPresetState = {
    // By coworker id; `null` once read and set one by one.
    presets: Record<string, CapabilityPreset | null>
    setPreset: (agentId: string, preset: CapabilityPreset | null) => void
}

/** The capability preset of each coworker read so far: the Capabilities panel writes it, the card's badge follows. */
export const useAgentPresetStore = create<AgentPresetState>(set => ({
    presets: {},
    setPreset: (agentId, preset) => set(state => (state.presets[agentId] === preset ? state : { presets: { ...state.presets, [agentId]: preset } })),
}))
