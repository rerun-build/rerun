'use client'

import { useTranslations } from 'next-intl'

import type { ThreadActivity, ThreadRow } from '@rerun/contracts'
import { ThreadBranchRow, useOriginAgentName, type ThreadPeekOwner } from '@/components/agent/sheet/ThreadBranch'
import { isEngineCallTitle } from '@/lib/chat/session-title'
import { UsersIcon } from '@/lib/icons'

/**
 * What General shows of the thread another coworker keeps with this one: every call one of its
 * conversations sends carries on that single thread (RER-1645). The bubble names the caller and the
 * conversation it calls from, the row under it is the thread's, as `ThreadBranch` draws it.
 */
export function CoworkerRequests({ thread, onOpen, owner, activity }: { thread: ThreadRow; onOpen: () => void; owner?: ThreadPeekOwner; activity?: ThreadActivity }) {
    const t = useTranslations('agent.coworkerRequests')
    const tOpener = useTranslations('agent.threadBranch.opener')
    const originAgentName = useOriginAgentName(thread)
    // A thread called from a General, or on a new subject, keeps the engine's name, which already says who
    // called: the name is not said twice.
    const namedByEngine = originAgentName !== null && isEngineCallTitle(thread.title)
    const askedBy = !originAgentName ? tOpener('askedByUnknown') : namedByEngine ? tOpener('askedBy', { name: originAgentName }) : t('askedBy', { name: originAgentName, title: thread.title })
    return (
        <div className="flex w-full flex-col gap-2" data-thread-row={thread.id}>
            <div className="w-fit max-w-full rounded-2xl rounded-es-md bg-muted px-3 py-1.5 text-xs text-foreground/80">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <UsersIcon aria-hidden className="size-3 shrink-0" />
                    <span className="truncate">{askedBy}</span>
                </span>
                {thread.firstMessage && <span className="mt-0.5 line-clamp-2 pe-0.5 break-words">{thread.firstMessage}</span>}
            </div>
            <ThreadBranchRow thread={thread} owner={owner} activity={activity} onOpen={onOpen} />
        </div>
    )
}
