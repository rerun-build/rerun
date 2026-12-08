import { useEffect, useMemo, useRef, useState } from 'react'

import { cachedDraft, type CacheEntry } from '@/data/local-cache'

/**
 * What the composer of a conversation holds, kept on the phone when the person leaves it, as the web
 * keeps it. `conversation` is the session, or `general` / `new` before one is born: a General not
 * born yet is not a new thread, each keeps its own draft.
 */
export function useConversationDraft(workspaceId: number | undefined, agentId: string, conversation: string) {
    const kept = useMemo(() => (workspaceId === undefined ? null : cachedDraft(workspaceId, `${agentId}-${conversation}`)), [workspaceId, agentId, conversation])
    const [draft, setDraft] = useState(() => kept?.read() ?? '')
    // The workspace known only after the pane opened: what it kept is shown rather than written over.
    const [readFrom, setReadFrom] = useState(kept)
    if (readFrom !== kept) {
        setReadFrom(kept)
        if (!readFrom && kept && !draft) setDraft(kept.read() ?? '')
    }
    return [draft, setDraft, kept] as const
}

// A message being edited again is not a draft: the one kept before stays. A conversation born while
// its draft was typed takes it along, and the draft of a new conversation is free for the next one.
export function useKeepDraft(kept: CacheEntry<string> | null, draft: string, editing: boolean) {
    const before = useRef(kept)
    useEffect(() => {
        const previous = before.current
        before.current = kept
        if (previous && previous !== kept) previous.forget()
    }, [kept])
    useEffect(() => {
        if (editing || !kept || (kept.read() ?? '') === draft) return
        if (draft) kept.save(draft)
        else kept.forget()
    }, [kept, draft, editing])
}
