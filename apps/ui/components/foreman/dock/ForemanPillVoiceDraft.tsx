'use client'

import { ChromeButton } from '@rerun/ui/chrome'
import { useTranslations } from 'next-intl'

import type { VoiceDraftProps } from '@/components/chat/voice-draft/voice-draft'
import { VoiceDraftBadge } from '@/components/chat/voice-draft/VoiceDraftBadge'
import { VoiceDraftPlayer } from '@/components/chat/voice-draft/VoiceDraftPlayer'
import { SendIcon, XIcon } from '@/lib/icons'

/** What was said while holding Space and could not leave: the pill keeps it until it is sent or thrown away. */
export function ForemanPillVoiceDraft({ draft, onSend, onDiscard }: VoiceDraftProps) {
    const t = useTranslations('chat.voice')
    return (
        <span className="flex h-full min-w-0 flex-1 items-center gap-2">
            <span className="min-w-0 flex-1">
                <VoiceDraftPlayer draft={draft} size="compact" />
            </span>
            <VoiceDraftBadge state={draft.state} />
            <span className="flex shrink-0 items-center">
                <ChromeButton type="button" icon={XIcon} aria-label={t('discardLabel')} disabled={draft.state === 'sending'} onClick={onDiscard} />
                <ChromeButton type="button" icon={SendIcon} aria-label={t('sendLabel')} disabled={draft.state !== 'ready' || !onSend} onClick={onSend} />
            </span>
        </span>
    )
}
