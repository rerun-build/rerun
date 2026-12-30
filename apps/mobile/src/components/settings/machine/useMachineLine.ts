import type { MachineHealthView, MachineUpdateState } from '@rerun/contracts'
import { useCallback, useState } from 'react'

import { useAuth } from '@/auth/AuthProvider'
import { readMachineHealth, useMachineHealthPoll } from '@/data/machine-transition'

export type MachineLine = NonNullable<MachineHealthView['machine']>
export type MachineRestartView = NonNullable<MachineHealthView['restart']>

// The machine reports its memory every few seconds and its disk every minute: a settings page reads
// it again every half minute while it is in front.
const REFRESH_MS = 30_000

type MachineSettings = { line: MachineLine | null | undefined; update: MachineUpdateState | null; restart: MachineRestartView | null }

// The machine as the settings show it: its line (undefined while the hub answers, null without a machine
// to read: before a plan, a self-hosted install, a hub from before the line), the newer engine it could
// run, and its restart (null from a hub before it). `markUpdateWaiting`: someone just asked for it, ahead
// of the next read. `refresh`: that read, at once.
export function useMachineSettings(): MachineSettings & { markUpdateWaiting: () => void; refresh: () => Promise<unknown> } {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [machine, setMachine] = useState<MachineSettings>({ line: undefined, update: null, restart: null })
    const onView = useCallback((view: MachineHealthView) => setMachine({ line: view.machine ?? null, update: view.update?.state ?? null, restart: view.restart ?? null }), [])
    useMachineHealthPoll(REFRESH_MS, onView)
    const markUpdateWaiting = useCallback(() => setMachine(current => ({ ...current, update: 'waiting' })), [])
    const refresh = useCallback(async () => accessToken && workspaceId && readMachineHealth({ accessToken, workspaceId }, onView), [accessToken, workspaceId, onView])
    return { ...machine, markUpdateWaiting, refresh }
}

export function useMachineLine(): MachineLine | null | undefined {
    return useMachineSettings().line
}
