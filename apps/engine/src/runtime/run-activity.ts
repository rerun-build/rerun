// Work a run does outside its stream (a summary between two steps) sends no part: whoever watches the
// stream for silence (`followSubRun`) is told here that the run is still at work.
const listeners = new Map<string, Set<() => void>>()

export function watchRunActivity(runId: string, onActivity: () => void): () => void {
    const watchers = listeners.get(runId) ?? new Set<() => void>()
    watchers.add(onActivity)
    listeners.set(runId, watchers)
    return () => {
        watchers.delete(onActivity)
        if (watchers.size === 0 && listeners.get(runId) === watchers) listeners.delete(runId)
    }
}

export function noteRunActivity(runId: string | undefined): void {
    if (runId === undefined) return
    for (const onActivity of listeners.get(runId) ?? []) onActivity()
}
