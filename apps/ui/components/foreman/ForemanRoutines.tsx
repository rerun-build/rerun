'use client'

import { FOREMAN_AGENT_ID, sleep } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import type { WorkspaceRoutine } from '@/app/api/_actions/agent-routines.actions'
import { findForemanThreadAction } from '@/app/api/_actions/foreman-conversation.actions'
import { EmptyState } from '@/components/ui/empty-state'
import { ReadError } from '@/components/ui/read-error'
import { RoutineMenu } from '@/components/routines/RoutineMenu'
import { RoutinesSkeleton } from '@/components/routines/RoutinesSkeleton'
import { useRoutines } from '@/components/routines/useRoutines'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { coversTheBoard } from '@/lib/foreman-open'
import { CalendarClockIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useForemanName } from '@/hooks/useForemanName'
import { RoutineList } from '@rerun/ui/foreman'

const readWorkspaceRoutines = () => readBootPart('workspaceRoutines')

function leaveForTheBoard() {
    // In a sheet, the Foreman covers the board: the agent's panel would open underneath.
    if (coversTheBoard()) useForemanStore.getState().close()
}

// A routine of the Chief of Staff's own is edited on its card: its Routines screen, on that routine.
function openEditor(routine: WorkspaceRoutine) {
    const board = useBoardStore.getState()
    if (routine.agentId === FOREMAN_AGENT_ID) {
        // Only the routine to land on: selecting it on the board would open a coworker's panel on nobody.
        useBoardStore.setState({ agentScheduleFocus: { agentId: routine.agentId, slug: routine.slug } })
        useForemanStore.getState().setCardScreen('scheduled')
        return
    }
    board.focusAgentOnBoard(routine.agentId, 'scheduled')
    board.openAgentSchedule(routine.agentId, routine.slug)
    leaveForTheBoard()
}

// The hub writes the thread of a run once the engine announces its session, a moment after it started.
const THREAD_WAITS_MS = [0, 500, 1_000, 1_500, 2_500]

// A run of one of its routines is a thread of the member who reads it: theirs opens in its chat, from
// this list as from its card. False when it is another member's, which stays with them.
export async function openForemanRun(engineSessionId: string): Promise<boolean> {
    for (const wait of THREAD_WAITS_MS) {
        if (wait) await sleep(wait)
        const threadId = await findForemanThreadAction(engineSessionId).catch(() => null)
        if (!threadId) continue
        const store = useForemanStore.getState()
        store.setTab('assistant')
        store.openThread(threadId)
        return true
    }
    return false
}

function openCoworkerRun(routine: WorkspaceRoutine, sessionId: string, runId: string) {
    const board = useBoardStore.getState()
    board.focusAgentOnBoard(routine.agentId, 'chat')
    board.setPendingOpenSession({ agentId: routine.agentId, sessionId, runId, title: routine.name })
    leaveForTheBoard()
}

// `active`: false while the list is mounted out of sight, so it reads nothing until it shows again.
export function ForemanRoutines({ docked, active = true, className }: { docked: boolean; active?: boolean; className?: string }) {
    const t = useTranslations('foreman.routines')
    const foremanName = useTranslations('workspaceView.foreman')('name', useForemanName())
    const agents = useBoardStore(state => state.agents)
    const openRun = (routine: WorkspaceRoutine, sessionId: string, runId: string) => {
        if (routine.agentId !== FOREMAN_AGENT_ID) return openCoworkerRun(routine, sessionId, runId)
        void openForemanRun(sessionId).then(opened => opened || toast.success(t('started', { name: routine.name })))
    }
    const list = useRoutines({ load: readWorkspaceRoutines, enabled: active, onRunStarted: openRun })

    if (list.error) {
        return (
            <div className={cn('p-3', className)}>
                <ReadError error={list.error} onRetry={list.retry} />
            </div>
        )
    }

    if (!list.routines) {
        return <RoutinesSkeleton className={className} />
    }

    if (list.routines.length === 0) {
        return (
            <div className={cn('flex flex-col', className)}>
                <EmptyState icon={CalendarClockIcon} title={t('emptyTitle')} description={t('emptyDescription')} />
            </div>
        )
    }

    return (
        <RoutineList
            routines={list.routines}
            now={list.now}
            agentNameOf={agentId => (agentId === FOREMAN_AGENT_ID ? foremanName : (agents.find(agent => agent.id === agentId)?.name ?? t('unknownCoworker')))}
            onOpen={openEditor}
            onToggle={list.toggle}
            isSaving={list.isSaving}
            renamingKey={list.renamingKey}
            onRename={list.rename}
            onCancelRename={list.cancelRename}
            renderMenu={routine => <RoutineMenu routine={routine} canRename={list.canRename} onRename={() => list.startRename(routine)} onEdit={() => openEditor(routine)} onRunNow={() => list.runNow(routine)} />}
            docked={docked}
            className={className}
        />
    )
}
