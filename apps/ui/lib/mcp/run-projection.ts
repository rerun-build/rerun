export function projectRun(run: { id: string; status: string; sessionId: string; provider: string | null; model: string | null; triggerSource: string | null; triggerSlug: string | null; stepCount: number; inputTokens: number | null; outputTokens: number | null; totalTokens: number | null; cachedInputTokens: number | null; cacheWriteTokens?: number | null; reasoningTokens: number | null; costMicros: number | null; startedAt: string; finishedAt: string | null; error: string | null; exitCode?: number | null }) {
    return {
        runId: run.id,
        status: run.status,
        sessionId: run.sessionId,
        provider: run.provider,
        model: run.model,
        trigger: run.triggerSlug ? `${run.triggerSource ?? 'unknown'}:${run.triggerSlug}` : run.triggerSource,
        steps: run.stepCount,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        totalTokens: run.totalTokens,
        cachedInputTokens: run.cachedInputTokens,
        // Absent on an engine from before system.db v18.
        cacheWriteTokens: run.cacheWriteTokens ?? null,
        reasoningTokens: run.reasoningTokens,
        costUsd: run.costMicros === null ? null : run.costMicros / 1_000_000,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        error: run.error,
        // Set on the run of a script routine once it ended with a code.
        exitCode: run.exitCode ?? null,
    }
}

type RowIdOf = (engineAgentId: string) => string | null

// Who started a run, with a coworker named by its id in the app. Null for a run from before the engine
// recorded it; a coworker deleted since, or out of the caller's reach, keeps its kind without an id.
export function projectStarter(run: { starterKind?: string | null; starterId?: string | null }, rowIdOf: RowIdOf): { kind: string; id: string | null } | null {
    if (!run.starterKind) return null
    const id = run.starterId ?? null
    return { kind: run.starterKind, id: run.starterKind === 'coworker' && id ? rowIdOf(id) : id }
}

// The conversation of the coworker that called this one. `originSessionId` stays the engine's id, like
// every `sessionId` of the API, and is dropped with the coworker when it is out of reach.
export function projectOrigin(run: { originAgentId?: string | null; originSessionId?: string | null }, rowIdOf: RowIdOf): { originAgentId: string | null; originSessionId: string | null } {
    const originAgentId = run.originAgentId ? rowIdOf(run.originAgentId) : null
    return { originAgentId, originSessionId: originAgentId ? (run.originSessionId ?? null) : null }
}
