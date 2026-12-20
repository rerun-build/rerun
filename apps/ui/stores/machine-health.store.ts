import type { MachineReading, MachineResources, MachineTransitionView } from '@rerun/contracts'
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
    setMachineHealth: (health: { resources: MachineResources | null; saturated: boolean; transition: MachineTransitionView | null }) => void
    markBack: () => void
    refreshMachine: (workspaceId: number) => Promise<void>
}

export const useMachineHealthStore = create<MachineHealthState>(set => ({
    resources: null,
    saturated: false,
    transition: null,
    back: false,
    machine: null,
    setMachineHealth: ({ resources, saturated, transition }) => set(transition ? { resources, saturated, transition, back: false } : { resources, saturated, transition }),
    markBack: () => {
        if (backTimer) clearTimeout(backTimer)
        set({ back: true })
        backTimer = setTimeout(() => set({ back: false }), BACK_MS)
    },
    refreshMachine: async workspaceId => set({ machine: { workspaceId, reading: await readBootPart('machine') } }),
}))
