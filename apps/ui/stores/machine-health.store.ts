import type { MachineBackupView, MachineReading, MachineResources, MachineRestartState, MachineTransitionView, MachineUpdate } from '@rerun/contracts'
import { create } from 'zustand'

import { readBootPart } from '@/lib/boot/read-boot-part'
import { RESTARTING, transitionView } from '@/lib/machine/machine-transition'

// How long the board says the machine is back before it gets out of the way.
const BACK_MS = 5_000
// How long the app says the backup is done.
const BACKED_UP_MS = 4_000

let backTimer: ReturnType<typeof setTimeout> | null = null

// What the 10 s health poll last read of the workspace's machine: the engine's own sample, whether
// its host sees it saturated while the engine does not answer, and otherwise what stopped it.
type MachineHealth = {
    resources: MachineResources | null
    saturated: boolean
    transition: MachineTransitionView | null
    update: MachineUpdate | null
    // A restart was asked for and waits for the work in progress to end.
    restartWaiting: boolean
    foremanWorking: boolean
}

// `back`: a transition just ended, for the moment the board says the machine is back.
// `backup`: the one the machine sends while its engine keeps answering, then the moment that says it is done.
// `machine`: its size and how full its host last saw it, read for the workspace menu, with the
// workspace it was read for.
type MachineHealthState = MachineHealth & {
    back: boolean
    backup: MachineBackupView | null
    machine: { workspaceId: number; reading: MachineReading | null } | null
    // The question every "Update workspace" button opens before the machine restarts.
    confirmingUpdate: boolean
    confirmingRestart: boolean
    setMachineHealth: (health: MachineHealth) => void
    markBack: () => void
    showBackup: (backup: MachineBackupView | null) => void
    refreshMachine: (workspaceId: number) => Promise<void>
    setConfirmingUpdate: (open: boolean) => void
    markUpdateWaiting: () => void
    setConfirmingRestart: (open: boolean) => void
    markRestart: (state: MachineRestartState | null) => void
}

export const useMachineHealthStore = create<MachineHealthState>((set, get) => ({
    resources: null,
    saturated: false,
    transition: null,
    back: false,
    backup: null,
    machine: null,
    update: null,
    confirmingUpdate: false,
    confirmingRestart: false,
    restartWaiting: false,
    foremanWorking: false,
    setMachineHealth: health => set(health.transition ? { ...health, back: false } : health),
    markBack: () => {
        if (backTimer) clearTimeout(backTimer)
        set({ back: true })
        backTimer = setTimeout(() => set({ back: false }), BACK_MS)
    },
    showBackup: backup => {
        if (backup === 'done' && get().backup !== 'done') setTimeout(() => set(state => (state.backup === 'done' ? { backup: null } : {})), BACKED_UP_MS)
        set({ backup })
    },
    refreshMachine: async workspaceId => set({ machine: { workspaceId, reading: await readBootPart('machine') } }),
    setConfirmingUpdate: confirmingUpdate => set({ confirmingUpdate }),
    // Ahead of the next poll, which reads the same from the hub.
    markUpdateWaiting: () => set(state => ({ update: state.update && { ...state.update, state: 'waiting' } })),
    setConfirmingRestart: confirmingRestart => set({ confirmingRestart }),
    // Ahead of the next poll too: asked for, started, or cancelled.
    markRestart: state => set({ restartWaiting: state === 'waiting', ...(state === 'starting' && { transition: transitionView(RESTARTING), back: false }) }),
}))
