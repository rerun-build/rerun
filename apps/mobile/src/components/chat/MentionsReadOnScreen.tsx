import { useEffect, useEffectEvent } from 'react'

import { useInbox } from '@/data/InboxProvider'

// A teammate's mention leaves the inbox once its conversation is on screen. Never on a read of the
// transcript: the Home preloads conversations nobody opened. Apart, so the inbox changing redraws
// nothing of the conversation.
export function MentionsReadOnScreen({ sessionId, shown }: { sessionId: string | null; shown: boolean }) {
    const inbox = useInbox()
    const waiting = inbox.state === 'ready' && sessionId ? inbox.items.filter(item => item.status === 'mentioned' && item.sessionId === sessionId) : []
    const waitingKey = waiting.map(item => item.id).join(',')
    const markRead = useEffectEvent(() => inbox.markRead(waiting))
    useEffect(() => {
        if (shown && waitingKey) markRead()
    }, [shown, waitingKey])
    return null
}
