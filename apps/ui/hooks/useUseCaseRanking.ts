'use client'

import { useEffect, useState } from 'react'
import type { UseCaseSearchAnswer } from '@/app/api/use-case-search/route'
import type { UseCaseRanking } from '@/lib/templates/use-cases'
import { useSession } from '@/supabase/session/SessionProvider'

const SETTLE_MS = 300

// Answers for the library's session, per workspace since an organization narrows its library: going
// back to an earlier search costs no second call. Null for a search that failed: that one stays word
// for word, the next one asks again.
const answers = new Map<string, UseCaseRanking | null>()
// Without an embedding key (a self-hosted install), the server says so once and is not asked again.
let unavailable = false

async function fetchAnswer(query: string, signal: AbortSignal): Promise<UseCaseSearchAnswer> {
    const res = await fetch(`/api/use-case-search?${new URLSearchParams({ q: query })}`, { signal })
    if (!res.ok) throw new Error(`use case search: ${res.status}`)
    return (await res.json()) as UseCaseSearchAnswer
}

/**
 * The use cases closest in meaning to `query`, once the person stops typing. `ranking` is null while
 * there is none for this query (nothing typed, the server has no embedding key, or this search
 * failed): the library then searches word for word. `pending` is true while one is on its way.
 */
export function useUseCaseRanking(query: string, enabled: boolean): { ranking: UseCaseRanking | null; pending: boolean } {
    const workspaceId = useSession().workspace?.id
    const q = query.trim()
    const key = `${workspaceId ?? 'none'}:${q}`
    const asking = enabled && q !== '' && !unavailable
    const [, bumpVersion] = useState(0)

    useEffect(() => {
        if (!asking || answers.has(key)) return
        const controller = new AbortController()
        const settle = () => {
            if (!controller.signal.aborted) bumpVersion(v => v + 1)
        }
        const timer = setTimeout(() => {
            fetchAnswer(q, controller.signal).then(
                answer => {
                    if (answer.available) answers.set(key, answer.ranking)
                    else unavailable = true
                    settle()
                },
                () => {
                    // Replaced by the next keystroke: nothing failed.
                    if (controller.signal.aborted) return
                    answers.set(key, null)
                    settle()
                },
            )
        }, SETTLE_MS)
        return () => {
            controller.abort()
            clearTimeout(timer)
        }
    }, [asking, key, q])

    if (!asking) return { ranking: null, pending: false }
    if (!answers.has(key)) return { ranking: null, pending: true }
    return { ranking: answers.get(key) ?? null, pending: false }
}
