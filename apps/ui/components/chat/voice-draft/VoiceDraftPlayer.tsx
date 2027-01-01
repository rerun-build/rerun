'use client'

import { useVoicePlayback } from '@/components/chat/useVoicePlayback'
import { VoiceMessageBubble, type VoiceMessageBubbleSize } from '@/components/chat/VoiceMessageBubble'

import type { VoiceDraft } from './voice-draft'

/** The kept recording, played from this device: it is nowhere else yet. */
export function VoiceDraftPlayer({ draft, size }: { draft: VoiceDraft; size?: VoiceMessageBubbleSize }) {
    const playback = useVoicePlayback({ rawUrlFor: () => draft.audioUrl, src: draft.audioUrl, durationMs: draft.durationMs })
    return <VoiceMessageBubble size={size} playback={playback} durationMs={draft.durationMs} peaks={draft.peaks} />
}
