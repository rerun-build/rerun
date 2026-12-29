'use client'

import type { BootIdPart, BootLine, BootParts, BootPlainPart } from '@/app/api/bootstrap/parts'
import { RefusalError } from '@/hooks/useErrorText'
import { BOOT_PART_ID, MAX_BOOT_PARTS } from './protocol'

type Waiter = { resolve: (value: never) => void; reject: (error: Error) => void }

// The reads a board asks for while it opens land in the same few milliseconds, from hooks that know
// nothing of each other: they are gathered here and go out as one GET, whose answer streams back part
// by part. A read asked later goes out with whatever is asked alongside it.
const GATHER_MS = 15

// A screen says the refusal in the reader's language. `generic` is not one: the read may go through again.
// `cause` is what kept the hub from answering, for the logs only.
class BootPartError extends RefusalError {
    constructor(part: string, code: string, cause?: Error) {
        super(code === 'generic' ? {} : { code })
        this.name = 'BootPartError'
        this.message = `${part}: ${cause?.message ?? code}`
        this.cause = cause
    }
}

let gathering: Map<string, Waiter[]> | null = null

async function send(batch: Map<string, Waiter[]>): Promise<void> {
    const settle = (part: string, line: BootLine | null, cause?: Error) => {
        const waiters = batch.get(part)
        if (!waiters) return
        batch.delete(part)
        for (const waiter of waiters) {
            if (line && 'data' in line) waiter.resolve(line.data as never)
            else waiter.reject(new BootPartError(part, line && 'error' in line ? line.error : 'generic', cause))
        }
    }
    try {
        const response = await fetch(`/api/bootstrap?parts=${[...batch.keys()].join(',')}`, { headers: { accept: 'application/x-ndjson' }, cache: 'no-store' })
        if (!response.ok || !response.body) throw new Error(`bootstrap answered ${response.status}`)
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
        let pending = ''
        for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            pending += value
            const lines = pending.split('\n')
            pending = lines.pop() ?? ''
            for (const text of lines) {
                if (!text.trim()) continue
                const line = JSON.parse(text) as BootLine
                settle(line.key, line)
            }
        }
    } catch (err) {
        const cause = err instanceof Error ? err : new Error(String(err))
        for (const part of [...batch.keys()]) settle(part, null, cause)
        return
    }
    for (const part of [...batch.keys()]) settle(part, null, new Error('bootstrap left it unanswered'))
}

function enqueue<T>(key: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        // A full batch goes out now, and this part starts the next one.
        if (gathering && gathering.size >= MAX_BOOT_PARTS && !gathering.has(key)) gathering = null
        if (!gathering) {
            const batch = new Map<string, Waiter[]>()
            gathering = batch
            setTimeout(() => {
                if (gathering === batch) gathering = null
                void send(batch)
            }, GATHER_MS)
        }
        const waiters = gathering.get(key) ?? []
        waiters.push({ resolve: resolve as Waiter['resolve'], reject })
        gathering.set(key, waiters)
    })
}

// Rejects where the action it replaces would have thrown, with the code of the refusal.
export function readBootPart<K extends BootPlainPart>(part: K): Promise<BootParts[K]> {
    return enqueue(part)
}

// A part about one coworker, one conversation or one page, named by its id.
export function readBootPartFor<K extends BootIdPart>(part: K, id: string): Promise<BootParts[K]> {
    if (!BOOT_PART_ID.test(id)) return Promise.reject(new BootPartError(part, 'invalidRequest'))
    return enqueue(`${part}:${id}`)
}
