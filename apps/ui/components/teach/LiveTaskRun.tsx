'use client'

import type { TaughtRun } from '@rerun/contracts'
import { Appear } from '@rerun/ui/motion'
import type { UIMessage } from 'ai'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useState } from 'react'

import { pageStepItems } from '@/components/chat/computer/page-step-items'
import { MessageView } from '@/components/chat/MessageView'
import { StepGroup, type StepGroupItem } from '@/components/chat/StepGroup'
import { StepRow } from '@/components/chat/StepRow'
import { useVisibleInterval } from '@/hooks/useVisibleInterval'
import { readFromHub } from '@/lib/reads/read-from-hub'
import { iconOfSymbol } from '@/lib/tool-meta'
import { useTaughtTasksStore, type TaskRun } from '@/stores/taught-tasks.store'

const STEPS_EVERY_MS = 1000
const WRITTEN_WITHIN_MS = 5000
const RUNNING_ICON = { icon: iconOfSymbol('monitor') }

const isWritten = (messages: UIMessage[], toolCallId: string): boolean => messages.some(message => message.parts.some(part => 'toolCallId' in part && part.toolCallId === toolCallId))

// The task started from this tab that the conversation does not hold yet.
export function useLiveTaskRun(sessionId: string | null, messages: UIMessage[]): TaskRun | null {
    const run = useTaughtTasksStore(s => (sessionId ? s.runs[sessionId] : undefined))
    const ended = useTaughtTasksStore(s => s.ended)
    const written = !!run && isWritten(messages, run.toolCallId)
    useEffect(() => {
        if (written && run && sessionId) ended(sessionId, run.toolCallId)
    }, [written, run, sessionId, ended])
    return run && !written ? run : null
}

// Its steps as they are done, where the machine will write them once it is over. `face`: the coworker stands
// beside them, as beside the steps of a message.
export function LiveTaskRun({ run: { agentId, slug, name, toolCallId }, sessionId, face = false }: { run: TaskRun; sessionId: string; face?: boolean }) {
    const t = useTranslations('desktop.teach')
    const tTools = useTranslations('tools')
    const ended = useTaughtTasksStore(s => s.ended)
    const [progress, setProgress] = useState<TaughtRun>({ steps: [], done: false })
    const read = useCallback(async () => {
        const answer = await readFromHub('taughtRun', agentId, slug, toolCallId)
        if (answer) setProgress(answer)
        else ended(sessionId, toolCallId)
    }, [agentId, slug, toolCallId, sessionId, ended])
    useVisibleInterval(read, progress.done ? WRITTEN_WITHIN_MS : STEPS_EVERY_MS)

    const runningLabel = tTools('activities.task_run')
    const items: StepGroupItem[] = pageStepItems(progress.steps, { key: toolCallId, t: tTools })
    if (!progress.done) items.push({ key: `${toolCallId}-running`, iconProps: RUNNING_ICON, status: 'running', runningLabel, act: 'using', node: <StepRow iconProps={RUNNING_ICON} label={runningLabel} status="running" /> })
    return (
        <Appear className="flex flex-col gap-4">
            <MessageView message={{ id: `${toolCallId}-asked`, role: 'user', parts: [{ type: 'text', text: t('runMessage', { name }) }] }} />
            {items.length > 0 && <StepGroup items={items} agentId={face ? agentId : undefined} act="done" />}
        </Appear>
    )
}
