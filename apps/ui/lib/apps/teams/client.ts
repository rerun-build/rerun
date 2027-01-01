import { sleep } from '@rerun/contracts'

// One HTTP call to Microsoft, whichever service answers: Entra and Graph, Azure Resource Manager, or the
// Bot Connector. No 'server-only': the daily task runs outside Next.

const TIMEOUT_MS = 30_000
const MAX_WAIT_MS = 10_000

export class MicrosoftError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        // Seconds Microsoft asks to wait, on a 429.
        readonly retryAfter: number | null = null,
        // What was being asked, for the logs: adding a coworker is six calls in a row.
        readonly step = '',
    ) {
        super(message)
        this.name = 'MicrosoftError'
    }
}

// For a deletion: what is already gone from Microsoft is deleted.
export function unlessGone(err: unknown): void {
    if (!(err instanceof MicrosoftError) || (err.status !== 404 && err.status !== 410)) throw err
}

type ErrorBody = { error?: string | { code?: string; message?: string }; error_description?: string; message?: string }

// The last word of the path, without the ids around it: 'POST servicePrincipals'.
function stepOf(method: string, url: string): string {
    const word = new URL(url).pathname.split('/').findLast(part => /^[a-z]+$/i.test(part))
    return `${method} ${word ?? ''}`.trim()
}

function failureOf(response: Response, text: string, step: string): MicrosoftError {
    let body: ErrorBody = {}
    try {
        body = JSON.parse(text) as ErrorBody
    } catch {
        // A gateway in front of Microsoft answers in HTML: its status says enough.
    }
    const code = typeof body.error === 'string' ? body.error : (body.error?.code ?? String(response.status))
    const message = (typeof body.error === 'object' ? body.error.message : body.error_description) ?? body.message ?? response.statusText
    return new MicrosoftError(response.status, code, message, response.status === 429 ? Number(response.headers.get('retry-after')) || 1 : null, step)
}

type MicrosoftRequest = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; url: string; token?: string; json?: unknown; form?: Record<string, string>; zip?: Uint8Array }

export async function microsoftCall<T = Record<string, unknown>>({ method = 'GET', url, token, json, form, zip }: MicrosoftRequest): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' }
    if (token) headers.authorization = `Bearer ${token}`
    if (json !== undefined) headers['content-type'] = 'application/json'
    if (zip) headers['content-type'] = 'application/zip'
    const body = json !== undefined ? JSON.stringify(json) : form ? new URLSearchParams(form) : zip ? new Blob([new Uint8Array(zip)]) : undefined
    const response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) })
    const text = await response.text()
    if (!response.ok) throw failureOf(response, text, stepOf(method, url))
    return (text ? JSON.parse(text) : {}) as T
}

type Retry = { attempts?: number; when: (err: MicrosoftError) => boolean; waitMs?: number; wait?: (ms: number) => Promise<unknown> }

// Entra takes a few seconds to show an app it just created, and Teams slows a busy thread down: both are
// asked again rather than given up on.
export async function retrying<T>(call: () => Promise<T>, { attempts = 5, when, waitMs = 2_000, wait = sleep }: Retry): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await call()
        } catch (err) {
            if (!(err instanceof MicrosoftError) || attempt >= attempts || !when(err)) throw err
            await wait(Math.min(err.retryAfter ? err.retryAfter * 1000 : waitMs, MAX_WAIT_MS))
        }
    }
}
