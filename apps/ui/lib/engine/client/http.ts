import { BRAIN_READER_HEADER } from '@rerun/contracts'

import { forgetMachineAt } from '@/lib/engine/engine-memory'
import { isNetworkFailure } from '@/lib/net/network-error'

import type { EngineConnection } from '../types'
import { EngineRequestError, EngineUnreachableError, jsonObjectOf } from './errors'

// Every file of this folder is bundled for the browser too (the client is imported by client
// components): none of them may import a server-only module, not even dynamically.

export const CHAT_TIMEOUT_MS = Number(process.env.ENGINE_CHAT_TIMEOUT_MS) || 60 * 60 * 1000

// A stopped/unreachable engine makes fetch hang on TCP connect for minutes. Next.js runs Server
// Actions sequentially, so one hanging engine call blocks every later action (Restart included).
// Fail fast unless the caller opts into a longer timeout via its own signal (chat, update).
export const DEFAULT_TIMEOUT_MS = 10_000

// Staging and gzipping a whole agent folder is well past the fail-fast budget.
export const ARCHIVE_TIMEOUT_MS = 5 * 60 * 1000

export function authHeaders(conn: EngineConnection): Record<string, string> {
    return { ...(conn.apiKey ? { Authorization: `Bearer ${conn.apiKey}` } : {}), ...(conn.brainReader ? { [BRAIN_READER_HEADER]: JSON.stringify(conn.brainReader) } : {}) }
}

export function buildHeaders(conn: EngineConnection): Record<string, string> {
    return { 'Content-Type': 'application/json', ...authHeaders(conn) }
}

export async function fetchEngine(url: string, init: RequestInit): Promise<Response> {
    try {
        return await fetch(url, init)
    } catch (err) {
        if (isNetworkFailure(err)) {
            forgetMachineAt(url)
            throw new EngineUnreachableError(err)
        }
        throw err
    }
}

// The error a refused call throws, worded `rerun-engine <method> <path> failed: <status> <body>`.
// `quoteBody: false` leaves the body out of the message, for the routes that never showed it.
export async function refusedRequest(res: Response, method: string, path: string, { quoteBody = true }: { quoteBody?: boolean } = {}): Promise<EngineRequestError> {
    const text = await res.text().catch(() => 'Unknown error')
    const message = `rerun-engine ${method} ${path} failed: ${res.status}${quoteBody ? ` ${text}` : ''}`
    return new EngineRequestError(message, res.status, { method, path, body: jsonObjectOf(text) })
}

export async function request<T>(conn: EngineConnection, path: string, init: RequestInit, parse: (data: unknown) => T): Promise<T> {
    const signal = init.signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS)
    const res = await fetchEngine(`${conn.baseUrl}${path}`, { ...init, signal, headers: { ...buildHeaders(conn), ...(init.headers ?? {}) } })
    if (!res.ok) throw await refusedRequest(res, init.method ?? 'GET', path)
    if (res.status === 204) return parse(null)
    const text = await res.text()
    return parse(text ? JSON.parse(text) : null)
}
