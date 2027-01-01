import { isEngineTransition, settleMachineBackup, settleMachineTransition, type EngineTransition, type MachineBackupView, type MachineHealthView, type MachineTransition, type MachineTransitionView, type RestoreStage } from '@rerun/contracts'
import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'

import { fetchMachineHealth } from '@/api/machine'
import { useAuth } from '@/auth/AuthProvider'
import { moduleStore } from '@/lib/module-store'

// How long the Home says the machine is back before the banner goes away.
const BACK_MS = 5_000
// How long the app says the backup is done, as on the web.
const BACKED_UP_MS = 4_000
// While the machine is away or sends a backup, the chat reads it as often as the web board does.
export const AWAY_REFRESH_MS = 15_000
// Two screens that read the machine as they mount (the Home beside a chat) see one moment of it: the
// second read says nothing the first did not, and must not count as a second silence.
const DUPLICATE_READ_MS = 5_000

// `back`: a transition just ended, for the moment the Home says the machine is back. `restartStrikes`:
// the reads in a row that found the engine silent for no recorded reason. `readAt`: the last read kept.
// `welcome`: how far a workspace waking from its sleep is, which the whole app waits behind.
// `backup`: the one the machine sends while its engine keeps answering, then the moment that says it is done.
type MachineState = { workspaceId: number | null; transition: MachineTransitionView | null; backup: MachineBackupView | null; back: boolean; restartStrikes: number; readAt: number; welcome: RestoreStage | null }

const store = moduleStore<MachineState>(() => ({ workspaceId: null, transition: null, backup: null, back: false, restartStrikes: 0, readAt: 0, welcome: null }))
let backTimer: ReturnType<typeof setTimeout> | null = null

// What the last read of the hub said of the workspace's machine. An older hub sends no `transition`:
// nothing is away. A saturated machine is silent too, with its own banner: it has not come back.
export function reportMachineHealth(workspaceId: number, view: MachineHealthView) {
    const now = Date.now()
    const state = store.get()
    const sameWorkspace = state.workspaceId === workspaceId
    const welcome = view.welcome ?? null
    const woke = sameWorkspace && state.welcome !== null
    if (sameWorkspace && now - state.readAt < DUPLICATE_READ_MS && !woke) return
    const reading = view.transition ?? null
    // Once the welcome is over, a first silent read does not bring back the restore it covered.
    const settled = settleMachineTransition(reading, sameWorkspace && !woke ? state.transition : null, sameWorkspace ? state.restartStrikes : 0)
    const transition = settled.transition
    const backup = settleMachineBackup(view.backup ?? null, sameWorkspace ? state.backup : null)
    const backupEnded = backup === 'done' && !(sameWorkspace && state.backup === 'done')
    // The welcome says it is back in its own words.
    const cameBack = sameWorkspace && !woke && state.transition !== null && reading === null && view.alert?.kind !== 'saturated'
    store.set({ workspaceId, transition, backup, back: cameBack || (sameWorkspace && state.back && !transition), restartStrikes: settled.restartStrikes, readAt: now, welcome })
    if (backupEnded) setTimeout(() => store.get().backup === 'done' && store.set({ ...store.get(), backup: null }), BACKED_UP_MS)
    if (!cameBack) return
    if (backTimer) clearTimeout(backTimer)
    backTimer = setTimeout(() => store.set({ ...store.get(), back: false }), BACK_MS)
}

const useMachineState = store.useValue

// What the machine of the signed-in workspace goes through, null when it answers.
export function useMachineTransition(): MachineTransitionView | null {
    const { me } = useAuth()
    const current = useMachineState()
    return current.workspaceId === me?.workspace.id ? current.transition : null
}

// The backup the machine of the signed-in workspace is sending, or has just sent.
export function useMachineBackup(): MachineBackupView | null {
    const { me } = useAuth()
    const current = useMachineState()
    return current.workspaceId === me?.workspace.id ? current.backup : null
}

// The stage of a workspace waking from its sleep, null on any other.
export function useMachineWelcome(): RestoreStage | null {
    const { me } = useAuth()
    const current = useMachineState()
    return current.workspaceId === me?.workspace.id ? current.welcome : null
}

export function useMachineAway(): MachineTransition | null {
    return useMachineTransition()?.kind ?? null
}

function useEngineAway() {
    const away = useMachineAway()
    return isEngineTransition(away) ? away : null
}

// True for a few seconds after the machine came back.
export function useMachineBack(): boolean {
    const { me } = useAuth()
    const current = useMachineState()
    return current.workspaceId === me?.workspace.id && current.back
}

// How often a screen reads the machine: `restingMs` while it answers, and as often as the web board
// while it is away, sends a backup, or has just been found silent once, so a restart shows before it is over.
export function useMachineReadEvery(restingMs: number): number {
    const { me } = useAuth()
    const current = useMachineState()
    const watching = current.workspaceId === me?.workspace.id && (current.transition !== null || current.backup !== null || current.restartStrikes > 0)
    return watching ? AWAY_REFRESH_MS : restingMs
}

// A chat reads the machine once a minute, so an update that starts while it is open is explained.
const CHAT_REFRESH_MS = 60_000

// What a chat says over its composer: the engine away (nothing can be sent), or back for a moment.
export function useChatMachineNotice(): EngineTransition | 'back' | null {
    const away = useEngineAway()
    const back = useMachineBack()
    useMachineHealthPoll(useMachineReadEvery(CHAT_REFRESH_MS))
    return away ?? (back ? 'back' : null)
}

// False when nothing came back, offline for a moment or a hub away: the next read tells.
export function readMachineHealth(caller: { accessToken: string; workspaceId: number }, onView?: (view: MachineHealthView) => void): Promise<boolean> {
    return fetchMachineHealth(caller)
        .then(view => {
            reportMachineHealth(caller.workspaceId, view)
            onView?.(view)
            return true
        })
        .catch(() => false)
}

// Reads the machine while a screen that needs it is in front, every `intervalMs`.
export function useMachineHealthPoll(intervalMs: number, onView?: (view: MachineHealthView) => void) {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    useFocusEffect(
        useCallback(() => {
            if (!accessToken || !workspaceId) return
            const read = () => readMachineHealth({ accessToken, workspaceId }, onView)
            read()
            const timer = setInterval(read, intervalMs)
            return () => clearInterval(timer)
        }, [accessToken, workspaceId, intervalMs, onView])
    )
}
