import type { MachineHealthView } from '@rerun/contracts'
import { useCallback, useState } from 'react'

import { useMachineHealthPoll } from '@/data/machine-transition'

export type MachineLine = NonNullable<MachineHealthView['machine']>

// The machine reports its memory every few seconds and its disk every minute: a settings page reads
// it again every half minute while it is in front.
const REFRESH_MS = 30_000

// The machine's line of the settings: undefined while the hub answers, null without a machine to read
// (before a plan, a self-hosted install, a hub from before the line).
export function useMachineLine(): MachineLine | null | undefined {
    const [line, setLine] = useState<MachineLine | null | undefined>(undefined)
    const onView = useCallback((view: MachineHealthView) => setLine(view.machine ?? null), [])
    useMachineHealthPoll(REFRESH_MS, onView)
    return line
}
