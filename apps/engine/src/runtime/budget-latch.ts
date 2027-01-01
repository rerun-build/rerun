import { APICallError } from 'ai'
import { RERUN_BUDGET_ERROR_CODE, RERUN_BUDGET_MODEL_SCOPE } from '@rerun/contracts'

// In-memory on purpose: a restart or a top-up must not leave schedules paused, and the next
// successful managed run clears it anyway. After the TTL the next due run is the probe.
const LATCH_MS = 10 * 60_000

// One credit pays for every Rerun model, so a refusal holds them all. Except where an organization pays for some of
// them with a key: the hub says so in its refusal, which then holds the model asked for alone.
const EVERY_MODEL = '*'
const latchedUntil = new Map<string, number>()

export function armBudgetLatch(model: string = EVERY_MODEL, now = Date.now()): void {
    latchedUntil.set(model, now + LATCH_MS)
}

export function clearBudgetLatch(model?: string): void {
    if (model === undefined) return latchedUntil.clear()
    latchedUntil.delete(model)
    latchedUntil.delete(EVERY_MODEL)
}

// Without a model, whether any of them is held.
export function isBudgetLatched(model?: string, now = Date.now()): boolean {
    const untils = model === undefined ? [...latchedUntil.values()] : [latchedUntil.get(model), latchedUntil.get(EVERY_MODEL)]
    return untils.some(until => until !== undefined && now < until)
}

// What the refusal holds: the model it names when the hub says the others are paid for another way, else every one.
export function budgetLatchTarget(error: unknown, model: string): string | undefined {
    return refusalScope(error) === RERUN_BUDGET_MODEL_SCOPE ? model : undefined
}

function refusalScope(error: unknown): unknown {
    if (!APICallError.isInstance(error) || !error.responseBody) return null
    try {
        return (JSON.parse(error.responseBody) as { scope?: unknown } | null)?.scope
    } catch {
        return null
    }
}

export function isRerunBudgetError(error: unknown): boolean {
    if (APICallError.isInstance(error)) {
        if (error.statusCode === 402) return true
        if (typeof error.responseBody === 'string' && error.responseBody.includes(RERUN_BUDGET_ERROR_CODE)) return true
    }
    return String(error).includes(RERUN_BUDGET_ERROR_CODE)
}
