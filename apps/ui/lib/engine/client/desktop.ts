import { desktopStatusSchema, takeoverResultSchema, type DesktopApp, type DesktopStatus, type TakeoverResult } from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { request } from './http'

// The screen of one agent on the Box. Starting it and opening a browser on a slow page both
// outlast the fail-fast budget.
const DESKTOP_TIMEOUT_MS = 45_000

export async function startDesktop(conn: EngineConnection, agentId: string, timeZone?: string): Promise<DesktopStatus> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/desktop/session`, { method: 'POST', body: JSON.stringify(timeZone ? { timeZone } : {}), signal: AbortSignal.timeout(DESKTOP_TIMEOUT_MS) }, d => desktopStatusSchema.parse(d))
}

export async function openDesktopApp(conn: EngineConnection, agentId: string, app: DesktopApp): Promise<void> {
    await request(conn, `/agents/${encodeURIComponent(agentId)}/desktop/apps`, { method: 'POST', body: JSON.stringify({ app }), signal: AbortSignal.timeout(DESKTOP_TIMEOUT_MS) }, () => undefined)
}

export async function startTakeover(conn: EngineConnection, agentId: string, url?: string): Promise<void> {
    await request(conn, `/agents/${encodeURIComponent(agentId)}/desktop/takeover`, { method: 'POST', body: JSON.stringify(url ? { url } : {}), signal: AbortSignal.timeout(DESKTOP_TIMEOUT_MS) }, () => undefined)
}

// keepOpen leaves the window on the coworker's screen for the run it resumes. An engine that predates
// it ignores the flag, closes the window and says nothing of `open`.
export async function finishTakeover(conn: EngineConnection, agentId: string, { keepOpen = false } = {}): Promise<TakeoverResult> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/desktop/takeover${keepOpen ? '?keepOpen=1' : ''}`, { method: 'DELETE', signal: AbortSignal.timeout(DESKTOP_TIMEOUT_MS) }, d => takeoverResultSchema.parse(d))
}
