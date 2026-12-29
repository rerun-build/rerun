import type { MachineReading, MachineResources, MachineTransitionView, MachineUpdate } from '@rerun/contracts'
import { create } from 'zustand'

import { readBootPart } from '@/lib/boot/read-boot-part'

// How long the board says the machine is back before it gets out of the way.
const BACK_MS = 5_000

let backTimer: ReturnType<typeof setTimeout> | null = null

// What the 10 s health poll last read of the workspace's machine: the engine's own sample, whether
// its host sees it saturated while the engine does not answer, and otherwise what stopped it.
// `back`: a transition just ended, for the moment the board says the machine is back.
// `machine`: its size and how full its host last saw it, read for the workspace menu, with the
// workspace it was read for.
type MachineHealthState = {
    resources: MachineResources | null
    saturated: boolean
    transition: MachineTransitionView | null
    back: boolean
    machine: { workspaceId: number; reading: MachineReading | null } | null
    update: MachineUpdate | null
    // The question every "Update workspace" button opens before the machine restarts.
    confirmingUpdate: boolean
    setMachineHealth: (health: { resources: MachineResources | null; saturated: boolean; transition: MachineTransitionView | null; update: MachineUpdate | null }) => void
    markBack: () => void
    refreshMachine: (workspaceId: number) => Promise<void>
    setConfirmingUpdate: (open: boolean) => void
    markUpdateWaiting: () => void
}

export const useMachineHealthStore = create<MachineHealthState>(set => ({
    resources: null,
    saturated: false,
    transition: null,
    back: false,
    machine: null,
    update: null,
    confirmingUpdate: false,
    setMachineHealth: health => set(health.transition ? { ...health, back: false } : health),
    markBack: () => {
        if (backTimer) clearTimeout(backTimer)
        set({ back: true })
        backTimer = setTimeout(() => set({ back: false }), BACK_MS)
    },
    refreshMachine: async workspaceId => set({ machine: { workspaceId, reading: await readBootPart('machine') } }),
    setConfirmingUpdate: confirmingUpdate => set({ confirmingUpdate }),
    // Ahead of the next poll, which reads the same from the hub.
    markUpdateWaiting: () => set(state => ({ update: state.update && { ...state.update, state: 'waiting' } })),
}))
