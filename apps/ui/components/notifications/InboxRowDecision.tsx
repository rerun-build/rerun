'use client'

import { pendingHitlLabel } from '@rerun/contracts'
import type { RowDecisionProps } from '@rerun/ui/inbox'
import { Button } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { use, useEffect, useRef } from 'react'

import { useGlanceRequest } from '@/components/coworker-glance/useGlanceRequest'
import type { InboxItem } from '@/hooks/useInboxItems'
import { useInboxPeek } from '@/hooks/useInboxPeek'
import { connectSlugOf, InboxRowPeeksContext } from '@/hooks/useInboxRowPeeks'
import { PlugIcon } from '@/lib/icons'

/**
 * The buttons of a « Needs you » row, only when there is a decision: the choices of a question, Approve
 * / Decline, the app to connect. A question answered in words, several questions or a request the chat
 * holds have none: the row opens the conversation. The request comes read with the other rows'.
 */
export function InboxRowDecision({ item, onHold, onDecided, onGone, onOpen }: RowDecisionProps<InboxItem>) {
    if (item.mention || item.sessionIds) return null
    if (item.status === 'awaiting_connector') return <ConnectButton item={item} onOpen={onOpen} />
    if (item.status === 'awaiting_question' || item.status === 'awaiting_approval') return <Answers item={item} onHold={onHold} onDecided={onDecided} onGone={onGone} />
    return null
}

function Answers({ item, onHold, onDecided, onGone }: Omit<RowDecisionProps<InboxItem>, 'onOpen'>) {
    const t = useTranslations('notifications.inbox.decision')
    const tPeek = useTranslations('notifications.inbox.peek')
    const peeks = use(InboxRowPeeksContext)
    // What the receipt says, set as the answer leaves: the request settles once it has gone.
    const receiptRef = useRef<string | null>(null)
    const { request } = useGlanceRequest(
        item,
        answered => {
            if (!answered) onGone()
            else if (receiptRef.current) onDecided(receiptRef.current)
        },
        peeks?.peekOf(item)
    )
    // An answer that did not go lets the row follow the list again.
    const notice = request?.notice ?? null
    useEffect(() => {
        if (notice) onHold(false)
    }, [notice, onHold])
    if (!request) return null
    const held = !request.ready || request.sending
    const noticeLine = notice && (
        <p role="alert" className="w-full text-xs text-destructive">
            {notice === 'busy' ? tPeek('busy', { agent: item.agentName }) : tPeek('failed')}
        </p>
    )

    if (request.form === 'decide') {
        const decide = (decision: 'approve' | 'decline') => {
            receiptRef.current = t(decision === 'approve' ? 'approved' : 'declined')
            onHold(true)
            request.decide(decision)
        }
        return (
            <>
                <Button size="xs" disabled={held} onClick={() => decide('approve')}>
                    {t('approve')}
                </Button>
                <Button size="xs" variant="outline" disabled={held} onClick={() => decide('decline')}>
                    {t('decline')}
                </Button>
                {noticeLine}
            </>
        )
    }

    if (request.choices.length === 0) return null
    const choose = (choice: string) => {
        receiptRef.current = t('sent', { answer: choice })
        onHold(true)
        void request.reply(choice).then(sent => {
            if (!sent) onHold(false)
        })
    }
    return (
        <>
            {request.choices.map(choice => (
                <Button key={choice} size="xs" variant="outline" disabled={held} onClick={() => choose(choice)} className="max-w-full">
                    <span className="truncate">{choice}</span>
                </Button>
            ))}
            {noticeLine}
        </>
    )
}

// An app is connected where the coworker asked for it: the button names it and opens the conversation.
function ConnectButton({ item, onOpen }: { item: InboxItem; onOpen: () => void }) {
    const t = useTranslations('notifications.inbox.decision')
    const tHitlCue = useTranslations('chat.hitlCue')
    const peeks = use(InboxRowPeeksContext)
    const { peek } = useInboxPeek({ agentId: item.agentId, sessionId: item.id, engineSessionId: item.engineSessionId }, true, undefined, peeks?.peekOf(item))
    const pending = peek.state === 'ready' ? peek.peek.pending : null
    const slug = connectSlugOf(peek)
    const appName = slug ? (peeks?.appNameOf(slug) ?? null) : null

    if (!pending) return null
    const label = appName ? t('connect', { app: appName }) : pendingHitlLabel(pending.kind, pending.input, tHitlCue)
    return (
        <Button size="xs" variant="outline" onClick={onOpen} className="max-w-full">
            <PlugIcon className="size-3" />
            <span className="truncate">{label}</span>
        </Button>
    )
}
