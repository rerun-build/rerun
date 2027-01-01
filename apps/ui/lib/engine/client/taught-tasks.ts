import {
    runTaughtTaskSchema,
    saveTaughtTaskSchema,
    taughtRunSchema,
    taughtRunStartedSchema,
    taughtTaskSchema,
    taughtTasksListSchema,
    teachStartSchema,
    teachStatusSchema,
    teachStoppedSchema,
    type RunTaughtTask,
    type SaveTaughtTask,
    type TaughtRun,
    type TaughtRunStarted,
    type TaughtTask,
    type TeachStart,
    type TeachState,
} from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { request } from './http'

// Opening the coworker's browser on a slow page outlasts the fail-fast budget.
const BROWSER_TIMEOUT_MS = 45_000

const teachPath = (agentId: string) => `/agents/${encodeURIComponent(agentId)}/teach`
const tasksPath = (agentId: string) => `/agents/${encodeURIComponent(agentId)}/taught-tasks`
const taskPath = (agentId: string, slug: string) => `${tasksPath(agentId)}/${encodeURIComponent(slug)}`

export async function readTeaching(conn: EngineConnection, agentId: string): Promise<TeachState | null> {
    return request(conn, teachPath(agentId), {}, d => teachStatusSchema.parse(d).teaching)
}

export async function startTeaching(conn: EngineConnection, agentId: string, start: TeachStart): Promise<TeachState | null> {
    return request(conn, teachPath(agentId), { method: 'POST', body: JSON.stringify(teachStartSchema.parse(start)), signal: AbortSignal.timeout(BROWSER_TIMEOUT_MS) }, d => teachStatusSchema.parse(d).teaching)
}

export async function stopTeaching(conn: EngineConnection, agentId: string): Promise<TaughtTask | null> {
    return request(conn, `${teachPath(agentId)}/stop`, { method: 'POST', signal: AbortSignal.timeout(BROWSER_TIMEOUT_MS) }, d => teachStoppedSchema.parse(d).task)
}

export async function discardTeaching(conn: EngineConnection, agentId: string): Promise<void> {
    await request(conn, teachPath(agentId), { method: 'DELETE', signal: AbortSignal.timeout(BROWSER_TIMEOUT_MS) }, () => undefined)
}

export async function listTaughtTasks(conn: EngineConnection, agentId: string): Promise<TaughtTask[]> {
    return request(conn, tasksPath(agentId), {}, d => taughtTasksListSchema.parse(d).tasks)
}

export async function readTaughtTask(conn: EngineConnection, agentId: string, slug: string): Promise<TaughtTask> {
    return request(conn, taskPath(agentId, slug), {}, d => taughtTaskSchema.parse(d))
}

export async function saveTaughtTask(conn: EngineConnection, agentId: string, slug: string, save: SaveTaughtTask): Promise<TaughtTask> {
    return request(conn, taskPath(agentId, slug), { method: 'PUT', body: JSON.stringify(saveTaughtTaskSchema.parse(save)) }, d => taughtTaskSchema.parse(d))
}

export async function deleteTaughtTask(conn: EngineConnection, agentId: string, slug: string): Promise<void> {
    await request(conn, taskPath(agentId, slug), { method: 'DELETE' }, () => undefined)
}

export async function runTaughtTask(conn: EngineConnection, agentId: string, slug: string, run: RunTaughtTask): Promise<TaughtRunStarted> {
    return request(conn, `${taskPath(agentId, slug)}/run`, { method: 'POST', body: JSON.stringify(runTaughtTaskSchema.parse(run)) }, d => taughtRunStartedSchema.parse(d))
}

export async function readTaughtRun(conn: EngineConnection, agentId: string, slug: string, toolCallId: string): Promise<TaughtRun> {
    return request(conn, `${taskPath(agentId, slug)}/runs/${encodeURIComponent(toolCallId)}`, {}, d => taughtRunSchema.parse(d))
}
