import { router } from 'expo-router'
import { useMemo, useState } from 'react'

import { useAuth } from '@/auth/AuthProvider'

import { useConversationRename } from '../useConversationRename'
import { useCoworkerConversations } from '../useCoworkerConversations'
import type { OriginChoice } from './general-threads'
import { NEW_THREAD, threadHref } from './thread-navigation'
import { ThreadsSheetView } from './ThreadsSheetView'
import { useGeneralThreads } from './useGeneralThreads'

// Every thread of a coworker, opened from its General: what waits on the person first, then what
// runs, then the rest. A pick closes the sheet and opens the thread on top of General.
export function ThreadsSheet({ agentId, name }: { agentId: string; name: string }) {
    const { session, me } = useAuth()
    const caller = session && me ? { accessToken: session.access_token, workspaceId: me.workspace.id } : null
    const { conversations: listed, loaded, reload } = useCoworkerConversations(agentId)
    const { titled } = useConversationRename(reload)
    const conversations = useMemo(() => listed.map(titled), [listed, titled])
    const [origin, setOrigin] = useState<OriginChoice>('all')
    const feed = useGeneralThreads(caller, agentId, conversations, origin)
    // The origin's last thread is gone (archived): the whole list shows again, and stays.
    if (origin !== 'all' && !feed.origins.some(entry => entry.origin === origin)) setOrigin('all')

    const go = (id: string) => {
        router.back()
        router.push(threadHref(agentId, id))
    }

    return <ThreadsSheetView name={name} threads={feed.threads} loaded={loaded && feed.settled} origins={feed.origins} origin={origin} onOriginChange={setOrigin} olderLeft={feed.olderLeft} loadingOlder={feed.loadingOlder} onLoadOlder={() => void feed.loadOlder()} onOpen={go} onNew={() => go(NEW_THREAD)} onClose={() => router.back()} />
}
