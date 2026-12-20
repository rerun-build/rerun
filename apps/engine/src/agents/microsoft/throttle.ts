// What Microsoft 365 Copilot's rate costs an account, kept per connection while the engine runs.
// Measured on a paid licence (16/12/2026): about 150 turns in an hour and a half, then every turn is
// refused in 2 s with `PerUserThrottled` ("We're temporarily unable to respond to this volume of
// requests"), still at 1 h 50, lifted by 2 h 50. A refusal may count as a request: while an account is
// blocked, nothing is sent but one probe an hour.

// Read as two hours from the first refusal: what the chat shows as the reset, and when the next probe goes.
const COPILOT_BLOCK_MS = 2 * 60 * 60_000
const PROBE_EVERY_MS = 60 * 60_000
// Two turns of one account at a time: Copilot answers parallel conversations, and more would spend the
// account's rate faster than any coworker needs.
const TURNS_PER_ACCOUNT = 2

type Block = { since: number; until: number; probedAt: number }

const blocks = new Map<string, Block>()

export function recordCopilotThrottled(connectionId: string, now = Date.now()): Block {
    const known = blocks.get(connectionId)
    const block = known && known.until > now ? { ...known, probedAt: now } : { since: now, until: now + COPILOT_BLOCK_MS, probedAt: now }
    blocks.set(connectionId, block)
    return block
}

export function recordCopilotServed(connectionId: string): void {
    blocks.delete(connectionId)
}

// The block a turn of this account meets now, or null when it may go. Past the hour since the last
// probe, one turn goes through to see whether Microsoft lifted it.
export function copilotBlock(connectionId: string, now = Date.now()): Block | null {
    const block = blocks.get(connectionId)
    if (!block) return null
    if (now >= block.until || now - block.probedAt >= PROBE_EVERY_MS) {
        block.probedAt = now
        return null
    }
    return block
}

type Waiter = () => void
const running = new Map<string, number>()
const waiting = new Map<string, Waiter[]>()

export async function withCopilotTurnSlot<T>(connectionId: string, run: () => Promise<T>): Promise<T> {
    if ((running.get(connectionId) ?? 0) >= TURNS_PER_ACCOUNT) await new Promise<void>(resolve => waiting.set(connectionId, [...(waiting.get(connectionId) ?? []), resolve]))
    running.set(connectionId, (running.get(connectionId) ?? 0) + 1)
    try {
        return await run()
    } finally {
        running.set(connectionId, (running.get(connectionId) ?? 1) - 1)
        const queue = waiting.get(connectionId) ?? []
        const next = queue.shift()
        if (queue.length) waiting.set(connectionId, queue)
        else waiting.delete(connectionId)
        next?.()
    }
}

export function forgetCopilotThrottle(connectionId: string): void {
    blocks.delete(connectionId)
}
