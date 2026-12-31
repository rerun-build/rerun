import { isRecord } from '@rerun/contracts'
import { jsonOrNull } from '@/lib/json'

// The JSON object an engine answered a refusal with, null for any other body.
export function jsonObjectOf(text: string): unknown {
    return /^\{[\s\S]*\}$/.test(text) ? jsonOrNull(text) : null
}

type EngineRequestDetail = { method: string; path: string; body: unknown }

// Carries the status so a caller can tell "this box predates the route" (404) or "someone saved
// first" (409) from a real failure, without parsing the message. `body` is the JSON object the engine
// answered with, read once; it is undefined on an error built from its message alone.
export class EngineRequestError extends Error {
    readonly method: string | undefined
    readonly path: string | undefined
    readonly body: unknown

    constructor(
        message: string,
        readonly status: number,
        detail?: EngineRequestDetail
    ) {
        super(message)
        this.name = 'EngineRequestError'
        this.method = detail?.method
        this.path = detail?.path
        this.body = detail?.body
    }
}

// The box did not answer at all (restarting, off the network, too slow). Its message is shown as is
// by every action that surfaces an engine error, so it is written for the person, not for the logs.
export class EngineUnreachableError extends Error {
    constructor(cause: unknown) {
        super("Couldn't reach your workspace's machine. It may be restarting, try again in a moment.", { cause })
        this.name = 'EngineUnreachableError'
    }
}

function uploadRefusal(body: string): string | null {
    const parsed = jsonOrNull(body)
    return isRecord(parsed) && typeof parsed.error === 'string' ? parsed.error : null
}

export class EngineUploadError extends Error {
    status: number
    constructor(status: number, body: string) {
        super(uploadRefusal(body) ?? `rerun-engine upload failed: ${status}`)
        this.status = status
        this.name = 'EngineUploadError'
    }
}

// The JSON body an engine answered a refusal with. An error built from its message alone (a test, an
// older caller) still carries the body at the end of that message.
export function engineErrorBody(err: unknown): unknown {
    if (err instanceof EngineRequestError && err.body !== undefined) return err.body
    const message = err instanceof Error ? err.message : ''
    const status = message.endsWith('}') ? /failed: \d+ \{/.exec(message) : null
    return status ? jsonOrNull(message.slice(status.index + status[0].length - 1)) : null
}

// The `{ error }` an engine answers a refusal it can explain with.
export function engineRefusal(err: unknown): string | null {
    const parsed = engineErrorBody(err) as { error?: unknown } | null
    return typeof parsed?.error === 'string' && parsed.error ? parsed.error : null
}
