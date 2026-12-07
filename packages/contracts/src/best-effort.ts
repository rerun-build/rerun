// Ids and flags that say where a failure happened. Never a request body, a token or a message text:
// the hub sends them on to PostHog.
export type BestEffortContext = Record<string, string | number | boolean | null | undefined>

export type BestEffortReporter = (error: unknown, label: string, context: BestEffortContext | undefined) => void

// On globalThis rather than in this module: Next compiles `instrumentation.ts` and the routes into
// separate module graphs, so a reporter kept here by the first would never be seen by the others.
const REPORTER = Symbol.for('rerun.best-effort-reporter')

type ReporterHolder = { [REPORTER]?: BestEffortReporter }

export function warnBestEffortFailure(error: unknown, label: string, context: BestEffortContext | undefined): void {
    if (context) console.warn(`[${label}]`, context, error)
    else console.warn(`[${label}]`, error)
}

// Where every failure of `bestEffort` goes from now on in this process, instead of `console.warn`:
// the engine's log, the hub's log plus PostHog. `null` puts `console.warn` back.
export function setBestEffortReporter(reporter: BestEffortReporter | null): void {
    const holder = globalThis as ReporterHolder
    if (reporter) holder[REPORTER] = reporter
    else delete holder[REPORTER]
}

export function reportBestEffortFailure(error: unknown, label: string, context?: BestEffortContext): void {
    const report = (globalThis as ReporterHolder)[REPORTER]
    if (!report) return warnBestEffortFailure(error, label, context)
    try {
        report(error, label, context)
    } catch {
        warnBestEffortFailure(error, label, context)
    }
}

// Work nobody waits for and whose failure changes nothing for the caller: it is started, never awaited,
// and a failure is reported under `label` instead of being lost.
export function bestEffort(work: PromiseLike<unknown>, label: string, context?: BestEffortContext): void {
    Promise.resolve(work).then(undefined, (error: unknown) => reportBestEffortFailure(error, label, context))
}
