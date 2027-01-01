'use client'

import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'

import { Message, MessageAction, MessageActions, MessageContent } from '@/components/ai-elements/message'
import { USER_BUBBLE_INK, USER_BUBBLE_SHAPE } from '@/components/chat/bubble-styles'
import { SendIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { VoiceDraftProps } from './voice-draft'
import { VoiceDraftBadge } from './VoiceDraftBadge'
import { VoiceDraftPlayer } from './VoiceDraftPlayer'

/** Already in the conversation, pale until it has really left. */
export function VoiceDraftMessage({ draft, onSend, onDiscard }: VoiceDraftProps) {
    const t = useTranslations('chat.voice')
    return (
        <Appear>
            <Message from="user">
                <MessageContent className={cn(USER_BUBBLE_SHAPE, USER_BUBBLE_INK, 'transition-opacity duration-(--motion-base) ease-standard', draft.state !== 'sending' && 'opacity-60')} data-ink>
                    <VoiceDraftPlayer draft={draft} />
                </MessageContent>
                <MessageActions className="-mt-1 justify-end">
                    <VoiceDraftBadge state={draft.state} />
                    <MessageAction tooltip={t('send')} label={t('sendLabel')} disabled={draft.state !== 'ready' || !onSend} onClick={onSend}>
                        <SendIcon className="size-3.5" />
                    </MessageAction>
                    <MessageAction tooltip={t('discard')} label={t('discardLabel')} disabled={draft.state === 'sending'} onClick={onDiscard}>
                        <XIcon className="size-3.5" />
                    </MessageAction>
                </MessageActions>
            </Message>
        </Appear>
    )
}
