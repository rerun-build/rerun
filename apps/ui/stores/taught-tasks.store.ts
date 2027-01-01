import { create } from 'zustand'

// A task started from this tab: the machine writes it in the conversation once it is over, so what it does
// meanwhile is shown under the thread.
export type TaskRun = { agentId: string; slug: string; name: string; toolCallId: string }

type TaughtTasksState = {
    // Moves each time a coworker's tasks changed from this tab: whatever lists or shows them reads them again.
    revisions: Record<string, number>
    changed: (agentId: string) => void
    // By the conversation each run is written in.
    runs: Record<string, TaskRun>
    started: (conversationId: string, run: TaskRun) => void
    ended: (conversationId: string, toolCallId: string) => void
}

export const useTaughtTasksStore = create<TaughtTasksState>(set => ({
    revisions: {},
    changed: agentId => set(({ revisions }) => ({ revisions: { ...revisions, [agentId]: (revisions[agentId] ?? 0) + 1 } })),
    runs: {},
    started: (conversationId, run) => set(({ runs }) => ({ runs: { ...runs, [conversationId]: run } })),
    ended: (conversationId, toolCallId) =>
        set(({ runs }) => {
            if (runs[conversationId]?.toolCallId !== toolCallId) return {}
            const { [conversationId]: _over, ...others } = runs
            return { runs: others }
        }),
}))
