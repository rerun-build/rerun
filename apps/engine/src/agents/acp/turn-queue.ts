import { AsyncLocalStorage } from 'node:async_hooks'

// One turn at a time on a connection: a coworker and the Chief of Staff on the same Kimi account wait
// for each other, so the account is never asked for two answers at once ("concurrent request limit").
// What a turn runs itself (a tool calling a delegate, a vision question on the same account) cannot
// wait for the turn that waits for it: it takes its turn in a queue of that turn instead, so the
// sub-coworkers a delegation starts in parallel still ask the account one after the other, while the
// turn that started them sits in a tool call. A turn already over holds nothing: what it left running
// queues with everyone else.

export type HeldTurn = { readonly connectionId: string; readonly id: number; readonly live: boolean; release: () => void }

type Slot = { waiting: Array<() => void> }

const slots = new Map<string, Slot>()
const heldTurns = new AsyncLocalStorage<ReadonlyMap<string, HeldTurn>>()
let nextId = 0

function release(key: string, slot: Slot): void {
    const next = slot.waiting.shift()
    if (next) next()
    else slots.delete(key)
}

function queueOf(connectionId: string): string {
    const holder = heldTurns.getStore()?.get(connectionId)
    return holder?.live ? `${connectionId}:${holder.id}` : connectionId
}

async function waitFor(key: string, signal: AbortSignal | undefined): Promise<Slot> {
    signal?.throwIfAborted()
    const slot = slots.get(key)
    if (!slot) {
        const taken = { waiting: [] }
        slots.set(key, taken)
        return taken
    }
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
    return slot
}

// Resolves with the turn once it may start; its release is called on its end, its error and its cancel alike.
export async function takeTurn(connectionId: string, signal?: AbortSignal): Promise<HeldTurn> {
    const key = queueOf(connectionId)
    const slot = await waitFor(key, signal)
    let live = true
    return {
        connectionId,
        id: ++nextId,
        get live() {
            return live
        },
        release: () => {
            if (!live) return
            live = false
            release(key, slot)
        },
    }
}

// Runs what a turn started (its tool calls) as part of that turn.
export function asTurnOf<T>(turn: HeldTurn, run: () => Promise<T>): Promise<T> {
    const held = new Map(heldTurns.getStore() ?? [])
    held.set(turn.connectionId, turn)
    return heldTurns.run(held, run)
}
