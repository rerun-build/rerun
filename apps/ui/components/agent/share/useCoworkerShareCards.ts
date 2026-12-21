'use client'

import { useCallback, useEffect, useState } from 'react'

import { readCoworkerShareAction, shareCoworkerAction, unshareCoworkerAction } from '@/app/api/_actions/coworker-share.actions'
import { cardsOf, type CoworkerShareCardId, type CoworkerShareDraft } from '@/lib/coworker-share/stats'

export type CoworkerShareCards = {
    draft: CoworkerShareDraft | null
    cards: CoworkerShareCardId[]
    failed: boolean
    retry: () => void
    // The page's link, made public first when it is not yet.
    publish: () => Promise<string>
    // Takes the page down: its link answers no more, the next publish gets a new one.
    unpublish: () => Promise<void>
}

// The coworker's numbers as its cards tell them, read when the dialog opens so the tile already shows
// them. The page stays private until a member agrees to publish it.
export function useCoworkerShareCards(agentId: string): CoworkerShareCards {
    const [draft, setDraft] = useState<CoworkerShareDraft | null>(null)
    const [failed, setFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        let cancelled = false
        readCoworkerShareAction(agentId).then(
            next => {
                if (!cancelled) setDraft(next)
            },
            () => {
                if (!cancelled) setFailed(true)
            },
        )
        return () => {
            cancelled = true
        }
    }, [agentId, attempt])

    const retry = useCallback(() => {
        setFailed(false)
        setAttempt(current => current + 1)
    }, [])

    const publish = useCallback(async () => {
        if (draft?.shared) return draft.link
        const link = await shareCoworkerAction(agentId)
        setDraft(current => (current ? { ...current, link, shared: true, stats: { ...current.stats, link } } : current))
        return link
    }, [agentId, draft])

    const unpublish = useCallback(async () => {
        await unshareCoworkerAction(agentId)
        setDraft(current => (current ? { ...current, shared: false } : current))
    }, [agentId])

    return { draft, cards: draft ? cardsOf(draft.stats) : [], failed, retry, publish, unpublish }
}
