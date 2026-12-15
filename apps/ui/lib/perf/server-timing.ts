import { isAdminEmail } from '@/lib/auth/admin-emails'

// Named durations of one request, sent back as a `Server-Timing` header to whoever may read them. The
// time each step of a sign-in check takes says something about the accounts behind it, so a production
// response only carries them for an admin; a local or self-hosted dev build always does.
export type ServerTiming = {
    measure<T>(name: string, work: Promise<T> | (() => Promise<T>)): Promise<T>
    record(name: string, startedAt: number): void
    header(): string
    entries(): ReadonlyArray<{ name: string; ms: number }>
}

const METRIC_NAME = /[^a-zA-Z0-9_-]/g

export function serverTiming(): ServerTiming {
    const measured: { name: string; ms: number }[] = []
    const record = (name: string, startedAt: number) => {
        measured.push({ name: name.replace(METRIC_NAME, '_'), ms: performance.now() - startedAt })
    }
    return {
        async measure(name, work) {
            const startedAt = performance.now()
            try {
                return await (typeof work === 'function' ? work() : work)
            } finally {
                record(name, startedAt)
            }
        },
        record,
        header: () => measured.map(({ name, ms }) => `${name};dur=${ms.toFixed(1)}`).join(', '),
        entries: () => measured,
    }
}

function mayReadServerTiming(email: string | null | undefined): boolean {
    return process.env.NODE_ENV !== 'production' || isAdminEmail(email)
}

// Returns the same response with the header added, or untouched when the caller may not read it. A
// streamed response keeps its body: only the headers are copied.
export function withServerTiming(response: Response, timing: ServerTiming, email: string | null | undefined): Response {
    if (!mayReadServerTiming(email) || timing.entries().length === 0) return response
    try {
        response.headers.append('Server-Timing', timing.header())
        return response
    } catch {
        // `Response.redirect` and some fetched responses have immutable headers.
        const headers = new Headers(response.headers)
        headers.append('Server-Timing', timing.header())
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
    }
}

const SLOW_SESSION_MS = Number(process.env.RERUN_SLOW_SESSION_MS ?? 400)

// A render cannot set a header once the proxy has answered, so the session read of a page is logged
// instead, and only when it was slow: one line per slow read, without who it was for.
// The steps are awaited one after the other, so their sum is the time spent.
export function logIfSlow(label: string, timing: ServerTiming): void {
    const total = timing.entries().reduce((sum, { ms }) => sum + ms, 0)
    if (total < SLOW_SESSION_MS) return
    console.warn(`[timing] ${label} ${timing.header()}`)
}
