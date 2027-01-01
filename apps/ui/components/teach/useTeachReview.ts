'use client'

import { TAUGHT_TASK_NAME_MAX, type TaughtStep, type TaughtTask } from '@rerun/contracts'
import { useCallback, useMemo, useState } from 'react'
import { toast } from 'sonner'

import { saveTaughtTaskAction } from '@/app/api/_actions/taught-tasks.actions'
import { toggled, type ChangingSteps } from '@/components/teach/taught-step'
import { useErrorText } from '@/hooks/useErrorText'
import { useTaughtTasksStore } from '@/stores/taught-tasks.store'

const NO_STEPS: TaughtStep[] = []
const NOTHING_CHANGES: ChangingSteps = new Set()

// Going through a task: its name and what changes each time, kept here until it is saved. A task read again
// (another take of it, a save from elsewhere) starts the review over.
export function useTeachReview(agentId: string, task: TaughtTask | null) {
    const errorText = useErrorText()
    const changed = useTaughtTasksStore(s => s.changed)
    const [edit, setEdit] = useState<{ task: TaughtTask; name?: string; changing?: ChangingSteps } | null>(null)
    const [saving, setSaving] = useState(false)
    const version = task?.draft ?? task?.saved ?? null
    const own = edit && edit.task === task ? edit : null
    const name = own?.name ?? task?.name ?? ''
    const shown = useMemo<ChangingSteps>(() => (version ? new Set(version.changing) : NOTHING_CHANGES), [version])
    const changing = own?.changing ?? shown

    const save = useCallback(
        async (next: { name?: string; changing?: ChangingSteps } = {}): Promise<TaughtTask | null> => {
            if (!task) return null
            setSaving(true)
            const result = await saveTaughtTaskAction(agentId, task.slug, { name: next.name ?? name, changing: [...(next.changing ?? changing)] })
            setSaving(false)
            if (!result.ok) {
                toast.error(errorText(result))
                return null
            }
            changed(agentId)
            return result.task
        },
        [agentId, task, name, changing, changed, errorText],
    )

    // On a task saved already nothing waits for a button: a change shows at once, and goes back if it was refused.
    const saveNow = async ({ name: renamed, toggle }: { name?: string; toggle?: string }): Promise<void> => {
        if (!task || saving) return
        const next = { name: renamed?.slice(0, TAUGHT_TASK_NAME_MAX) ?? name, changing: toggle ? toggled(changing, toggle) : changing }
        setEdit({ task, ...next })
        if (!(await save(next))) setEdit(null)
    }

    return {
        name,
        changing,
        steps: version?.steps ?? NO_STEPS,
        saving,
        save,
        saveNow,
        onNameChange: (value: string) => task && setEdit({ ...own, task, name: value.slice(0, TAUGHT_TASK_NAME_MAX) }),
        onToggle: (id: string) => task && setEdit({ ...own, task, changing: toggled(changing, id) }),
    }
}
