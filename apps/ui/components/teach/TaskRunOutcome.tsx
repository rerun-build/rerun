'use client'

import type { PageStepsResult } from '@rerun/contracts'

import { TaskStopNotice } from '@/components/teach/TaskStopNotice'
import type { TaskConversation } from '@/components/teach/task-conversation'
import { useDesktopStore } from '@/stores/desktop.store'

export function TaskRunOutcome({ conversation: { agentId, sessionId }, slug, result }: { conversation: TaskConversation; slug: string; result: PageStepsResult }) {
    const openDesktop = useDesktopStore(s => s.openDesktop)
    const openTeach = useDesktopStore(s => s.openTeach)
    return <TaskStopNotice result={result} onSignIn={() => openDesktop(agentId)} onAgain={() => openTeach(agentId, { again: slug, ...(sessionId ? { sessionId } : {}) })} />
}
