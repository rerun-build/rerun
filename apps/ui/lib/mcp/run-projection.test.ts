import { describe, expect, it } from 'vitest'

import { projectOrigin, projectRun, projectStarter } from './run-projection'

const RUN = { id: 'r1', status: 'error', sessionId: '', provider: null, model: null, triggerSource: 'schedule', triggerSlug: 'sync-prices', stepCount: 0, inputTokens: null, outputTokens: null, totalTokens: null, cachedInputTokens: null, reasoningTokens: null, costMicros: null, startedAt: '2026-11-26T08:00:00.000Z', finishedAt: '2026-11-26T08:00:04.000Z', error: 'exit code 2: boom' }

describe('projectRun', () => {
    it('carries the exit code of a script run', () => {
        expect(projectRun({ ...RUN, exitCode: 2 })).toMatchObject({ runId: 'r1', trigger: 'schedule:sync-prices', error: 'exit code 2: boom', exitCode: 2 })
    })

    it('says null for a run that has none, from an engine that sends it or not', () => {
        expect(projectRun({ ...RUN, exitCode: null }).exitCode).toBeNull()
        expect(projectRun(RUN).exitCode).toBeNull()
    })

    it('carries the tokens read from and written to the prompt cache, and the reasoning tokens', () => {
        const run = { ...RUN, inputTokens: 18422, outputTokens: 913, totalTokens: 19335, cachedInputTokens: 15360, cacheWriteTokens: 2048, reasoningTokens: 240 }
        expect(projectRun(run)).toMatchObject({ inputTokens: 18422, cachedInputTokens: 15360, cacheWriteTokens: 2048, reasoningTokens: 240 })
    })

    it('says null for the cache written by an engine that does not send it', () => {
        expect(projectRun(RUN)).toMatchObject({ cachedInputTokens: null, cacheWriteTokens: null, reasoningTokens: null })
        expect(projectRun({ ...RUN, cacheWriteTokens: null }).cacheWriteTokens).toBeNull()
    })
})

describe('projectStarter', () => {
    const rowIds = new Map([
        ['engine-alice', 'row-alice'],
        ['foreman', 'foreman'],
    ])
    const rowIdOf = (engineId: string) => rowIds.get(engineId) ?? null

    it('names the coworker that started the run by its id in the app', () => {
        expect(projectStarter({ starterKind: 'coworker', starterId: 'engine-alice' }, rowIdOf)).toEqual({ kind: 'coworker', id: 'row-alice' })
        expect(projectStarter({ starterKind: 'coworker', starterId: 'foreman' }, rowIdOf)).toEqual({ kind: 'coworker', id: 'foreman' })
    })

    it('keeps the kind without an id for a coworker deleted since or out of reach', () => {
        expect(projectStarter({ starterKind: 'coworker', starterId: 'engine-gone' }, rowIdOf)).toEqual({ kind: 'coworker', id: null })
    })

    it('keeps the id of any other starter as the engine wrote it', () => {
        expect(projectStarter({ starterKind: 'person', starterId: 'user-1' }, rowIdOf)).toEqual({ kind: 'person', id: 'user-1' })
        expect(projectStarter({ starterKind: 'schedule', starterId: 'sync-prices' }, rowIdOf)).toEqual({ kind: 'schedule', id: 'sync-prices' })
        expect(projectStarter({ starterKind: 'api', starterId: null }, rowIdOf)).toEqual({ kind: 'api', id: null })
    })

    it('says null for a run from before the engine recorded it, or from an engine that does not send it', () => {
        expect(projectStarter({ starterKind: null, starterId: null }, rowIdOf)).toBeNull()
        expect(projectStarter({}, rowIdOf)).toBeNull()
    })
})

describe('projectOrigin', () => {
    const rowIdOf = (engineId: string) => (engineId === 'engine-alice' ? 'row-alice' : null)

    it('names the calling coworker in the app and keeps the engine id of its conversation', () => {
        expect(projectOrigin({ originAgentId: 'engine-alice', originSessionId: 'session-a' }, rowIdOf)).toEqual({ originAgentId: 'row-alice', originSessionId: 'session-a' })
    })

    it('says nothing of a caller out of reach, nor of a run nobody called', () => {
        expect(projectOrigin({ originAgentId: 'engine-hidden', originSessionId: 'session-h' }, rowIdOf)).toEqual({ originAgentId: null, originSessionId: null })
        expect(projectOrigin({ originAgentId: null, originSessionId: null }, rowIdOf)).toEqual({ originAgentId: null, originSessionId: null })
        expect(projectOrigin({}, rowIdOf)).toEqual({ originAgentId: null, originSessionId: null })
    })
})
