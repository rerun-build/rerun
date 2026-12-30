import { bestEffort } from '@rerun/contracts'

import { isRefusal } from '@/hooks/useActionRead'

const FIRST_PAUSE_MS = 3_000
const LONGEST_PAUSE_MS = 60_000

// For a read whose failure has no place on screen: what it brings opens a part of the interface, which
// would stay closed until a reload. Asked again, further and further apart, until the hub answers or
// refuses it for a reason it names. Returns what stops it.
export function readUntilAnswered<T>(read: () => Promise<T>, label: string, onAnswer: (data: T) => void): () => void {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = (pauseMs: number) => {
        const answer = read().then(data => {
            if (!stopped) onAnswer(data)
        })
        bestEffort(
            answer.catch((error: unknown) => {
                if (!stopped && !isRefusal(error)) timer = setTimeout(() => ask(Math.min(pauseMs * 2, LONGEST_PAUSE_MS)), pauseMs)
                throw error
            }),
            label,
        )
    }
    ask(FIRST_PAUSE_MS)
    return () => {
        stopped = true
        clearTimeout(timer)
    }
}
