import type { MachineHealthView, MachineUpdateState } from '@rerun/contracts'
import { useCallback, useState } from 'react'

import { useMachineHealthPoll } from '@/data/machine-transition'

export type MachineLine = NonNullable<MachineHealthView['machine']>

// The machine reports its memory every few seconds and its disk every minute: a settings page reads
// it again every half minute while it is in front.
const REFRESH_MS = 30_000

type MachineSettings = { line: MachineLine | null | undefined; update: MachineUpdateState | null }

// The machine as the settings show it: its line (undefined while the hub answers, null without a machine
// to read: before a plan, a self-hosted install, a hub from before the line), and the newer engine it
// could run. `markUpdateWaiting`: someone just asked for it, ahead of the next read.
export function useMachineSettings(): MachineSettings & { markUpdateWaiting: () => void } {
    const [machine, setMachine] = useState<MachineSettings>({ line: undefined, update: null })
    const onView = useCallback((view: MachineHealthView) => setMachine({ line: view.machine ?? null, update: view.update?.state ?? null }), [])
    useMachineHealthPoll(REFRESH_MS, onView)
    const markUpdateWaiting = useCallback(() => setMachine(current => ({ ...current, update: 'waiting' })), [])
    return { ...machine, markUpdateWaiting }
}

export function useMachineLine(): MachineLine | null | undefined {
    return useMachineSettings().line
}
