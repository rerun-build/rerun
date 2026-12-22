'use client'

import { track } from '@rerun/analytics/client'
import { agentKindOfEngineId, type CoworkerDockNote, type CrewMember, type NotchIslandView } from '@rerun/contracts'
import { BuddyLooksProvider } from '@rerun/ui/iso-grid'
import { useCallback, useEffect, useMemo, useState } from 'react'

import type { IslandAlert, IslandDone, IslandRequest } from '@/components/desktop-shell/notch-island/island-model'
import { deployedBuildChanged, reloadAtMostEvery, VERSION_CHECK_INTERVAL_MS } from '@/components/deploy-update/deployed-build'
import { islandCrew } from '@/components/desktop-shell/notch-island/island-state'
import { NotchIsland } from '@/components/desktop-shell/notch-island/NotchIsland'
import { useIslandAlert, useIslandAlertPrefs, useIslandRequest } from '@/components/desktop-shell/notch-island/useIsland'
import { HolidayTheme } from '@/components/festive/HolidayTheme'
import { desktopShell } from '@/lib/desktop-shell/client'
import { dockEntryIdOf, dockLooksOf } from '@/lib/desktop-shell/coworker-dock'
import { DOCK_CLOCK_SKEW_MS } from '@/lib/desktop-shell/coworker-dock-notes'
import { acceleratorKeycaps } from '@/lib/desktop-shell/shortcut'
import { installWorkspaceHeader, pinTabWorkspace } from '@/lib/workspace/tab-workspace'

// The island's window is no tab of the app: its requests name the main window's workspace, which it
// pins as it is published.
installWorkspaceHeader()

const NO_COWORKERS: never[] = []

const RELOAD_KEY = 'notch-island-reloaded-at'
const RELOAD_COOLDOWN_MS = 10 * 60_000
// Long enough that a note let go just before is no longer fresh for the reloaded page, which would
// open on it again.
const RELOAD_AFTER_REST_MS = DOCK_CLOCK_SKEW_MS + 5_000

function islandApi() {
    return desktopShell('notchIsland')?.notchIsland ?? null
}

// ⌘Y allows, ⌘N denies, ⌘1 to ⌘4 pick an option: read only while the pointer is over the request.
function shortcutAnswer(event: KeyboardEvent, request: IslandRequest): string | null {
    if (!event.metaKey || event.altKey || event.ctrlKey) return null
    const key = event.key.toLowerCase()
    if (request.options?.length) {
        // The key of the digit, whatever the layout prints on it (`&` on a French keyboard).
        const index = Number(/^Digit(\d)$/.exec(event.code)?.[1] ?? key) - 1
        return Number.isInteger(index) && index >= 0 ? (request.options[index] ?? null) : null
    }
    if (key === 'y') return 'allow'
    if (key === 'n') return 'deny'
    return null
}

// The window loads its page once and keeps it as long as the app runs, and the app's deploy watcher
// stays out of it: it finds out about a deploy on its own, to reload once it rests.
function useDeployedBuildChanged() {
    const [changed, setChanged] = useState(false)
    useEffect(() => {
        if (changed) return
        const interval = window.setInterval(async () => {
            if (await deployedBuildChanged()) setChanged(true)
        }, VERSION_CHECK_INTERVAL_MS)
        return () => window.clearInterval(interval)
    }, [changed])
    return changed
}

/** The page of the desktop app's notch island: the state the main window publishes, drawn around the notch. */
export function NotchIslandWindow() {
    const [view, setView] = useState<NotchIslandView | null>(null)
    const [over, setOver] = useState(false)

    useEffect(() => {
        const api = islandApi()
        if (!api) return
        void api.get().then(next => next && setView(next))
        return api.onChange(setView)
    }, [])

    const workspaceKey = view?.state?.workspaceKey
    useEffect(() => {
        const workspaceId = Number(workspaceKey)
        if (Number.isSafeInteger(workspaceId) && workspaceId > 0) pinTabWorkspace(workspaceId)
    }, [workspaceKey])

    // The window gets the pointer's moves even while it lets the clicks through: they say when the
    // pointer comes over the island, which then takes the clicks.
    useEffect(() => {
        const move = (event: PointerEvent) => setOver(event.target instanceof Element && event.target.closest('[data-island-shape]') !== null)
        const leave = () => setOver(false)
        window.addEventListener('pointermove', move)
        document.documentElement.addEventListener('pointerleave', leave)
        return () => {
            window.removeEventListener('pointermove', move)
            document.documentElement.removeEventListener('pointerleave', leave)
        }
    }, [])
    useEffect(() => islandApi()?.setInteractive(over), [over])

    const coworkers = view?.state?.coworkers ?? NO_COWORKERS
    const crew = useMemo(() => islandCrew(coworkers), [coworkers])
    const looks = useMemo(() => dockLooksOf(coworkers), [coworkers])
    const nameOf = useCallback((agentId: string) => coworkers.find(coworker => coworker.id === dockEntryIdOf(agentId))?.name ?? '', [coworkers])

    // Read as notes come in, after the workspace is pinned above: the settings of the workspace shown.
    const readAlertPrefs = useIslandAlertPrefs(workspaceKey)
    const { note, dismiss } = useIslandAlert(view?.state?.notes, workspaceKey, over, view?.sounds === true, readAlertPrefs)
    const { request, send } = useIslandRequest(note, note ? nameOf(note.agentId) : '')

    const alert = useMemo((): IslandAlert | null => {
        if (!note) return null
        if (note.status === 'done') return { kind: 'done', done: { id: note.id, agentId: dockEntryIdOf(note.agentId), name: nameOf(note.agentId), title: note.title } }
        return request ? { kind: 'request', request } : null
    }, [note, request, nameOf])

    const openInApp = useCallback(
        (shown: CoworkerDockNote) => {
            islandApi()?.openNote(shown.id)
            dismiss()
        },
        [dismiss]
    )

    // A request answered somewhere else first, or one the coworker moved past, is finished in the app.
    const answer = useCallback(
        async (_request: IslandRequest, value: string) => {
            if (!note) return
            const outcome = await send(value)
            if (outcome !== 'sent') return openInApp(note)
            // Sent at once: the island folds away right after.
            track('desktop_window_message_sent', { window: 'notch_island', to: agentKindOfEngineId(note.agentId) === 'foreman' ? 'chief_of_staff' : 'coworker' }, { leavingPage: true })
            dismiss()
        },
        [note, send, dismiss, openInApp]
    )

    const openDone = useCallback(
        (done: IslandDone) => {
            const api = islandApi()
            if (!api || !note) return
            if (note.sessionId) api.openChat(done.agentId, note.sessionId)
            else api.open(done.agentId)
            api.markRead(note.id)
            dismiss()
        },
        [note, dismiss]
    )

    // Escape folds any request away; its answers only go once it can be answered here.
    const takesKeys = over && alert?.kind === 'request'
    useEffect(() => {
        islandApi()?.setFocusable(takesKeys)
        if (!takesKeys || alert?.kind !== 'request') return
        const answerable = !alert.request.open && !alert.request.busy
        const press = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                // A held key would fold the next request away too, before it was ever seen.
                if (!event.repeat) dismiss()
                return
            }
            const value = answerable ? shortcutAnswer(event, alert.request) : null
            if (!value) return
            event.preventDefault()
            void answer(alert.request, value)
        }
        window.addEventListener('keydown', press)
        return () => window.removeEventListener('keydown', press)
    }, [takesKeys, alert, answer, dismiss])

    const buildChanged = useDeployedBuildChanged()
    const resting = !note && !over
    useEffect(() => {
        if (!buildChanged || !resting) return
        const timer = window.setTimeout(() => reloadAtMostEvery(RELOAD_KEY, RELOAD_COOLDOWN_MS), RELOAD_AFTER_REST_MS)
        return () => window.clearTimeout(timer)
    }, [buildChanged, resting])

    const askShortcut = view?.quickAskShortcut ? acceleratorKeycaps(view.quickAskShortcut, 'mac').join('') : null

    return (
        <main data-notch-island className="flex h-dvh w-full justify-center overflow-hidden select-none">
            {view?.state && (
                <HolidayTheme>
                    <BuddyLooksProvider looks={looks}>
                        <NotchIsland
                            crew={crew}
                            alert={alert}
                            hasNotch={view.notch !== null}
                            notch={view.notch ?? undefined}
                            askShortcut={askShortcut}
                            onOpenMember={(member: CrewMember) => islandApi()?.open(member.id)}
                            onAnswer={(shown, value) => void answer(shown, value)}
                            onOpenRequest={() => note && openInApp(note)}
                            onDismiss={dismiss}
                            onOpenDone={openDone}
                            onAsk={() => islandApi()?.ask()}
                        />
                    </BuddyLooksProvider>
                </HolidayTheme>
            )}
        </main>
    )
}
