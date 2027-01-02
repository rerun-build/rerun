import { feedsToExtend, generalWindowOf, generalWindowStart, withCoworkerReactions } from '@rerun/contracts'
import { useMemo } from 'react'

import type { useCoworkerChat } from '@/chat/useCoworkerChat'
import { useMessageTimes } from '@/chat/useMessageTimes'

import type { GeneralThreadFeed } from './threads/useGeneralThreads'

type ReadConversation = Pick<ReturnType<typeof useCoworkerChat>, 'messages' | 'olderLeft' | 'loadingOlder' | 'loadOlder'>

// The messages a conversation shows, each with the emojis the coworker just set on it, and the threads
// General hangs between them.
export function useConversationWindow({ messages, olderLeft, loadingOlder, loadOlder }: ReadConversation, threadFeed: GeneralThreadFeed | undefined) {
    const messageTimes = useMessageTimes(messages)
    // General reads its messages and its threads a page at a time each, and shows nothing older than the
    // feed that has read the least far back: the messages above wait for the threads of their time.
    const feeds = useMemo(() => (threadFeed ? [{ oldest: messageTimes[0] ?? null, olderLeft }, { oldest: threadFeed.threads.at(-1)?.createdAt ?? null, olderLeft: threadFeed.olderLeft }] : null), [threadFeed, messageTimes, olderLeft])
    const windowStart = feeds ? generalWindowStart(feeds) : null
    const generalWindow = useMemo(() => generalWindowOf(messageTimes, threadFeed?.threads ?? [], windowStart), [messageTimes, threadFeed?.threads, windowStart])
    const { firstMessage } = generalWindow
    const shownMessages = useMemo(() => {
        const reacted = withCoworkerReactions(messages)
        return firstMessage > 0 ? reacted.slice(firstMessage) : reacted
    }, [messages, firstMessage])
    const threadRows = useMemo(() => ({ leading: generalWindow.placement.leading, after: new Map([...generalWindow.placement.after].map(([index, rows]) => [index - firstMessage, rows])) }), [generalWindow, firstMessage])
    const readOlder = () => {
        if (!feeds) return void loadOlder()
        const [readMessages, readThreads] = feedsToExtend(feeds)
        if (readMessages) void loadOlder()
        if (readThreads) void threadFeed?.loadOlder()
    }
    return { shownMessages, threadRows, loadingOlder: loadingOlder || !!threadFeed?.loadingOlder, readOlder }
}
