'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { RefusalError } from '@/hooks/useErrorText'

export type ActionRead<T> = {
    // The last answer for this key: kept while a retry reads it again, dropped when the key changes.
    data: T | undefined
    // What the read threw, until the next attempt answers. A refused action is thrown as a
    // RefusalError so the screen can say it in the reader's language.
    error: unknown
    loading: boolean
    retry: () => void
    // A local change to what was read (a row removed, a row edited), until the next read.
    update: (change: (current: T) => T) => void
}

// The server said no for a reason it named (a code of the `errors` catalog: admins only, a feature
// switched off): reading again gives the same answer. Anything else (the network, an engine that does
// not answer, an error the action did not expect and passed on without a code) may go through on retry.
export function isRefusal(error: unknown): error is RefusalError {
    return error instanceof RefusalError && !!error.refusal.code
}

type Answer<T> = { key: string; attempt: number; data: T | undefined; error: unknown }

// A read made from the browser, through a server action or a fetch. `key` names what is read: a new
// key reads again and drops the answer of the previous one, `null` reads nothing (a closed dialog).
// An answer that comes back for a key or an attempt that is no longer the current one is ignored.
export function useActionRead<T>(key: string | null, read: () => Promise<T>): ActionRead<T> {
    const latestRead = useRef(read)
    useEffect(() => {
        latestRead.current = read
    })

    const [attempt, setAttempt] = useState(0)
    const [answer, setAnswer] = useState<Answer<T> | null>(null)

    useEffect(() => {
        if (key === null) return
        let current = true
        latestRead.current().then(
            data => {
                if (current) setAnswer({ key, attempt, data, error: null })
            },
            (error: unknown) => {
                if (current) setAnswer(previous => ({ key, attempt, data: previous?.key === key ? previous.data : undefined, error: error ?? new Error('read failed') }))
            },
        )
        return () => {
            current = false
        }
    }, [key, attempt])

    const retry = useCallback(() => setAttempt(count => count + 1), [])
    const update = useCallback(
        (change: (current: T) => T) => setAnswer(previous => (previous && previous.key === key && previous.data !== undefined ? { ...previous, data: change(previous.data) } : previous)),
        [key],
    )

    const forKey = answer !== null && answer.key === key
    const settled = forKey && answer.attempt === attempt
    return {
        data: forKey ? answer.data : undefined,
        error: settled ? answer.error : null,
        loading: key !== null && !settled,
        retry,
        update,
    }
}
