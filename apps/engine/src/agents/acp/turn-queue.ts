import { AsyncLocalStorage } from 'node:async_hooks'

// One turn at a time on a connection: a coworker and the Chief of Staff on the same Kimi account wait
// for each other, so the account is never asked for two answers at once ("concurrent request limit").
// What a turn runs itself (a tool calling a delegate, a vision question on the same account) goes on
// in its place: waiting for the turn that waits for it would never end.

type Slot = { waiting: Array<() => void> }

const slots = new Map<string, Slot>()
const heldTurns = new AsyncLocalStorage<ReadonlySet<string>>()

function release(connectionId: string, slot: Slot): void {
    const next = slot.waiting.shift()
    if (next) next()
    else slots.delete(connectionId)
}

// Resolves with the release once the turn may start: on its end, its error and its cancel alike.
export async function takeTurn(connectionId: string, signal?: AbortSignal): Promise<() => void> {
    if (heldTurns.getStore()?.has(connectionId)) return () => {}
    signal?.throwIfAborted()
    const slot = slots.get(connectionId)
    if (!slot) slots.set(connectionId, { waiting: [] })
    else {
        await new Promise<void>((resolve, reject) => {
            const wake = () => {
                signal?.removeEventListener('abort', stop)
                resolve()
            }
            const stop = () => {
                slot.waiting.splice(slot.waiting.indexOf(wake), 1)
                reject(signal?.reason instanceof Error ? signal.reason : new Error('aborted'))
            }
            slot.waiting.push(wake)
            signal?.addEventListener('abort', stop, { once: true })
        })
    }
    const held = slots.get(connectionId)!
    let released = false
    return () => {
        if (released) return
        released = true
        release(connectionId, held)
    }
}

// Runs what a turn of the connection started (its tool calls) as part of that turn.
export function asTurnOf<T>(connectionId: string, run: () => Promise<T>): Promise<T> {
    const held = heldTurns.getStore()
    return heldTurns.run(new Set([...(held ?? []), connectionId]), run)
}
