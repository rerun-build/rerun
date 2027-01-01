'use server'

import { saveTaughtTaskSchema, taughtValuesSchema, type SaveTaughtTask, type TaughtRun, type TaughtTask, type TaughtValues, type TeachState } from '@rerun/contracts'
import { getTranslations } from 'next-intl/server'

import { readOrNothing } from '@/app/api/_services/read-or-nothing'
import { cardPlaceIn, conversationOfRun, resolveTaughtTasks } from '@/app/api/_services/taught-tasks.service'
import {
    deleteTaughtTask,
    discardTeaching,
    EngineRequestError,
    listTaughtTasks,
    readTaughtRun,
    readTaughtTask,
    readTeaching,
    requireEngineCapabilities,
    runTaughtTask,
    saveTaughtTask,
    startTeaching,
    stopTeaching,
    supportsTaughtTasks,
} from '@/lib/engine/client'
import { AppError, failure, failureOf, type ActionFailure, type ErrorCode } from '@/lib/i18n/action-error'

const REFUSALS: Partial<Record<number, ErrorCode>> = { 400: 'taughtTaskChanged', 403: 'coworkerBrowserOff', 404: 'taughtTaskGone', 409: 'coworkerScreenBusy' }

function failed(err: unknown): ActionFailure {
    if (err instanceof AppError) return failureOf(err)
    const code = err instanceof EngineRequestError ? REFUSALS[err.status] : undefined
    if (code) return failure(code)
    console.error('[taught-tasks]', err)
    return failure('desktopUnreachable')
}

// Null on a machine that cannot be shown a task yet: nothing then offers to. A machine that does not answer fails instead.
export async function listTaughtTasksAction(agentId: string): Promise<TaughtTask[] | null> {
    return readOrNothing(async () => {
        const { conn, engineAgentId } = await resolveTaughtTasks(agentId)
        await requireEngineCapabilities(conn)
        return (await supportsTaughtTasks(conn)) ? listTaughtTasks(conn, engineAgentId) : null
    }, null)
}

// Null once the task was deleted: its card stays in the conversation.
export async function readTaughtTaskAction(agentId: string, slug: string): Promise<TaughtTask | null> {
    const { conn, engineAgentId } = await resolveTaughtTasks(agentId)
    try {
        return await readTaughtTask(conn, engineAgentId, slug)
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) return null
        throw err
    }
}

export async function readTeachingAction(agentId: string): Promise<TeachState | null> {
    const { conn, engineAgentId } = await resolveTaughtTasks(agentId)
    return readTeaching(conn, engineAgentId)
}

// Null once the machine forgot the run, long after its end: the conversation holds what became of it.
export async function readTaughtRunAction(agentId: string, slug: string, toolCallId: string): Promise<TaughtRun | null> {
    const { conn, engineAgentId } = await resolveTaughtTasks(agentId)
    try {
        return await readTaughtRun(conn, engineAgentId, slug, toolCallId)
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) return null
        throw err
    }
}

export async function startTeachingAction(agentId: string, { sessionId, again }: { sessionId?: string; again?: string } = {}): Promise<{ ok: true; teaching: TeachState | null } | ActionFailure> {
    try {
        const [target, t] = await Promise.all([resolveTaughtTasks(agentId), getTranslations('desktop.teach')])
        if (!(await supportsTaughtTasks(target.conn))) return failure('desktopNeedsUpdate')
        const card = await cardPlaceIn(target, sessionId, t('showTask'))
        return { ok: true, teaching: await startTeaching(target.conn, target.engineAgentId, { card, ...(again ? { again } : {}) }) }
    } catch (err) {
        return failed(err)
    }
}

export async function stopTeachingAction(agentId: string): Promise<{ ok: true; task: TaughtTask | null } | ActionFailure> {
    try {
        const { conn, engineAgentId } = await resolveTaughtTasks(agentId)
        return { ok: true, task: await stopTeaching(conn, engineAgentId) }
    } catch (err) {
        return failed(err)
    }
}

export async function discardTeachingAction(agentId: string): Promise<{ ok: true } | ActionFailure> {
    try {
        const { conn, engineAgentId } = await resolveTaughtTasks(agentId)
        await discardTeaching(conn, engineAgentId)
        return { ok: true }
    } catch (err) {
        return failed(err)
    }
}

export async function saveTaughtTaskAction(agentId: string, slug: string, save: SaveTaughtTask): Promise<{ ok: true; task: TaughtTask } | ActionFailure> {
    try {
        const { conn, engineAgentId } = await resolveTaughtTasks(agentId)
        return { ok: true, task: await saveTaughtTask(conn, engineAgentId, slug, saveTaughtTaskSchema.parse(save)) }
    } catch (err) {
        return failed(err)
    }
}

export async function deleteTaughtTaskAction(agentId: string, slug: string): Promise<{ ok: true } | ActionFailure> {
    try {
        const { conn, engineAgentId } = await resolveTaughtTasks(agentId)
        await deleteTaughtTask(conn, engineAgentId, slug)
        return { ok: true }
    } catch (err) {
        return failed(err)
    }
}

export async function runTaughtTaskAction(agentId: string, slug: string, values: TaughtValues, sessionId?: string): Promise<{ ok: true; conversationId: string | null; toolCallId: string } | ActionFailure> {
    try {
        const [target, t] = await Promise.all([resolveTaughtTasks(agentId), getTranslations('desktop.teach')])
        const { name } = await readTaughtTask(target.conn, target.engineAgentId, slug)
        const card = await cardPlaceIn(target, sessionId, t('runMessage', { name }))
        const run = await runTaughtTask(target.conn, target.engineAgentId, slug, { values: taughtValuesSchema.parse(values), card })
        return { ok: true, conversationId: await conversationOfRun(target, run.sessionId, name), toolCallId: run.toolCallId }
    } catch (err) {
        return failed(err)
    }
}
