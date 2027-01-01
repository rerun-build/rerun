'use client'

import { changingFields, type TaughtTask, type TaughtValues, type TaughtVersion } from '@rerun/contracts'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { runTaughtTaskAction } from '@/app/api/_actions/taught-tasks.actions'
import { TeachDialog } from '@/components/teach/TeachDialog'
import { TeachRunDialog } from '@/components/teach/TeachRunDialog'
import type { TaskConversation } from '@/components/teach/task-conversation'
import { useErrorText } from '@/hooks/useErrorText'
import { openAgentConversation } from '@/lib/notifications/open-conversation'
import { useTaughtTasksStore } from '@/stores/taught-tasks.store'

type RunnableTask = { slug: string; name: string; version: TaughtVersion }

// Runs a saved task: at once, or after asking for the values that change each time. The run is written in the
// conversation given, or in one of its own, which opens.
export function useRunTask({ agentId, sessionId }: TaskConversation): { run: (task: TaughtTask) => void; running: boolean; dialog: ReactNode } {
    const errorText = useErrorText()
    const started = useTaughtTasksStore(s => s.started)
    const [asked, setAsked] = useState<RunnableTask | null>(null)
    const [asking, setAsking] = useState(false)
    const [running, setRunning] = useState(false)

    const start = async ({ slug, name }: Pick<RunnableTask, 'slug' | 'name'>, values: TaughtValues) => {
        setRunning(true)
        const result = await runTaughtTaskAction(agentId, slug, values, sessionId ?? undefined)
        setRunning(false)
        if (!result.ok) {
            toast.error(errorText(result))
            return
        }
        setAsking(false)
        if (!result.conversationId) return
        started(result.conversationId, { agentId, slug, name, toolCallId: result.toolCallId })
        if (result.conversationId !== sessionId) openAgentConversation(agentId, result.conversationId, name)
    }

    return {
        run: ({ slug, name, saved }) => {
            if (!saved || running) return
            if (changingFields(saved).length === 0) return void start({ slug, name }, {})
            setAsked({ slug, name, version: saved })
            setAsking(true)
        },
        running,
        dialog: (
            <TeachDialog open={asking} onClose={() => setAsking(false)}>
                {asked && <TeachRunDialog name={asked.name} version={asked.version} running={running} onRun={values => void start(asked, values)} />}
            </TeachDialog>
        ),
    }
}
