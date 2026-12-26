import type { Caller } from '@/api/client'
import { fetchBoard } from '@/api/board'
import { fetchInbox } from '@/api/inbox'
import { toHomeCoworkers } from '@/components/home/board'
import { cachedForeman } from '@/data/local-cache'

import { pushWatchSnapshot } from './sync'
import { watchInstalled } from './watch-link'

// The crew read again by the app woken in the background, for the watch, which would otherwise wait for
// the app to be opened. Faces not drawn yet stay out: nothing draws away from the Home.
export async function refreshWatch(caller: Caller): Promise<void> {
    if (!watchInstalled()) return
    const [{ agents, overview }, inbox] = await Promise.all([fetchBoard(caller), fetchInbox(caller)])
    await pushWatchSnapshot({ caller, items: inbox.items, coworkers: toHomeCoworkers(agents, overview), foremanName: cachedForeman(caller.workspaceId).read()?.name ?? null })
}
