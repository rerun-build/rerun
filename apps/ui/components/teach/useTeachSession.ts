'use client'

import type { TaughtStep, TaughtTask } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { discardTeachingAction, startTeachingAction, stopTeachingAction } from '@/app/api/_actions/taught-tasks.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { useNow } from '@/hooks/useNow'
import { useVisibleInterval } from '@/hooks/useVisibleInterval'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { TeachRequest } from '@/stores/desktop.store'
import { useTaughtTasksStore } from '@/stores/taught-tasks.store'

const STEPS_EVERY_MS = 1000

type Recording = { phase: 'recording'; since: number; startedAt: string; steps: TaughtStep[]; again?: string }
type Teaching = { phase: 'off' } | { phase: 'starting' } | Recording | { phase: 'ending'; steps: TaughtStep[] } | { phase: 'review'; task: TaughtTask | null; again?: string }

const OFF: Teaching = { phase: 'off' }

// A person shows the coworker a task on the screen this view drives: the machine notes what they do, this
// asks it for the steps each second, then hands over what it kept to be gone through. Leaving the view
// ends it there: the machine keeps it as a draft, whose card waits in the conversation.
export function useTeachSession(agentId: string, { sessionId }: { sessionId?: string }) {
    const errorText = useErrorText()
    const tasksChanged = useTaughtTasksStore(s => s.changed)
    const [teaching, setTeaching] = useState<Teaching>(OFF)
    const live = useRef<{ mounted: boolean; phase: Teaching['phase'] }>({ mounted: true, phase: 'off' })

    const move = useCallback((next: Teaching) => {
        live.current.phase = next.phase
        setTeaching(next)
    }, [])

    useEffect(() => {
        const current = live.current
        current.mounted = true
        return () => {
            current.mounted = false
            if (current.phase === 'recording') void stopTeachingAction(agentId).then(() => tasksChanged(agentId))
        }
    }, [agentId, tasksChanged])

    const start = useCallback(
        async ({ again }: Pick<TeachRequest, 'again'> = {}): Promise<boolean> => {
            if (live.current.phase === 'starting' || live.current.phase === 'recording') return false
            move({ phase: 'starting' })
            const result = await startTeachingAction(agentId, { again, sessionId })
            if (!live.current.mounted) {
                if (result.ok) void stopTeachingAction(agentId)
                return result.ok
            }
            if (!result.ok) {
                toast.error(errorText(result))
                move(OFF)
                return false
            }
            move({ phase: 'recording', since: Date.now(), startedAt: result.teaching?.startedAt ?? '', steps: result.teaching?.steps ?? [], again })
            return true
        },
        [agentId, sessionId, errorText, move],
    )

    // The machine ended it on its own (its browser was closed, no one touched it for long): what it kept is
    // the task written last.
    const reviewKept = useCallback(
        async ({ startedAt, again }: Recording) => {
            const tasks = await readBootPartFor('taughtTasks', agentId)
            const drafts = (tasks ?? []).filter(task => task.draft && (again ? task.slug === again : task.updatedAt >= startedAt))
            const latest = drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
            if (live.current.phase !== 'recording') return
            move({ phase: 'review', task: latest ?? null, again })
            tasksChanged(agentId)
        },
        [agentId, move, tasksChanged],
    )

    const recording = teaching.phase === 'recording' ? teaching : null
    const readSteps = useCallback(async () => {
        const state = await readBootPartFor('teaching', agentId)
        if (live.current.phase !== 'recording') return
        if (state) setTeaching(current => (current.phase === 'recording' ? { ...current, steps: state.steps } : current))
        else if (recording) await reviewKept(recording)
    }, [agentId, recording, reviewKept])
    const latestRead = useRef(readSteps)
    useEffect(() => {
        latestRead.current = readSteps
    })
    const readLatest = useCallback(() => latestRead.current(), [])
    useVisibleInterval(readLatest, recording ? STEPS_EVERY_MS : null)

    const stop = async () => {
        if (!recording) return
        move({ phase: 'ending', steps: recording.steps })
        const result = await stopTeachingAction(agentId)
        if (!live.current.mounted) return
        if (!result.ok) {
            toast.error(errorText(result))
            move(recording)
            return
        }
        move({ phase: 'review', task: result.task, again: recording.again })
        tasksChanged(agentId)
    }

    const discard = async () => {
        if (!recording) return
        move({ phase: 'ending', steps: recording.steps })
        const result = await discardTeachingAction(agentId)
        if (!live.current.mounted) return
        if (!result.ok) toast.error(errorText(result))
        move(result.ok ? OFF : recording)
    }

    const now = useNow(recording ? 1000 : null)
    return { teaching, seconds: recording ? Math.max(0, (now - recording.since) / 1000) : 0, start, stop, discard }
}
