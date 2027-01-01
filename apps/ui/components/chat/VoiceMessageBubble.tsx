'use client'

import { VoiceWaveform } from '@/components/chat/VoiceWaveform'
import type { VoicePlayback } from '@/components/chat/useVoicePlayback'
import { Spinner } from '@/components/ui/spinner'
import { PauseIcon, Play } from '@/lib/icons'
import { formatClock } from '@rerun/i18n/format'
import { cn } from '@/lib/utils'
import { PEAK_COUNT } from '@/lib/voice/peaks'
import { BorderBeam } from '@rerun/ui'
import { useTranslations } from 'next-intl'

// `bubble` is the size of a message; `compact` holds on a single line.
const SIZES = {
    bubble: { row: 'gap-2.5', button: 'size-8', icon: 'size-4', wave: 'w-32 shrink-0 sm:w-40', height: 32 },
    compact: { row: 'gap-2', button: 'size-6', icon: 'size-3', wave: 'min-w-0 flex-1', height: 20 },
} as const

export type VoiceMessageBubbleSize = keyof typeof SIZES

type VoiceMessageBubbleProps = {
    playback: VoicePlayback
    durationMs: number
    peaks: number[]
    size?: VoiceMessageBubbleSize
}

/** The player drawn inside the user bubble: play, the waveform to seek on, the timer. */
export function VoiceMessageBubble({ playback, durationMs, peaks, size = 'bubble' }: VoiceMessageBubbleProps) {
    const t = useTranslations('chat.voice')
    const { available, loading, playing, elapsedMs, progress, toggle, seekAt, audioProps } = playback
    const layout = SIZES[size]
    const levels = peaks.length > 0 ? peaks : Array.from({ length: PEAK_COUNT }, () => 0.25)

    return (
        <div className={cn('flex min-w-0 items-center', layout.row)}>
            <button
                type="button"
                onClick={toggle}
                disabled={!available || loading}
                aria-label={playing ? t('pause') : t('play')}
                className={cn('relative flex shrink-0 items-center justify-center rounded-full bg-foreground/10 text-foreground transition-colors hover:bg-foreground/20 disabled:opacity-50 in-data-ink:bg-bubble-ink/15 in-data-ink:text-bubble-ink in-data-ink:hover:bg-bubble-ink/25', layout.button)}
            >
                {loading ? <Spinner /> : playing ? <PauseIcon className={layout.icon} /> : <Play className={layout.icon} />}
                {playing && <BorderBeam animated pattern="arcs" tone="neutral" width={1} duration={3} />}
            </button>

            <button
                type="button"
                onClick={event => {
                    const bounds = event.currentTarget.getBoundingClientRect()
                    seekAt((event.clientX - bounds.left) / bounds.width)
                }}
                aria-label={t('seek')}
                className={cn('flex cursor-pointer items-center text-foreground in-data-ink:text-bubble-ink', layout.wave)}
            >
                <VoiceWaveform peaks={levels} progress={progress} height={layout.height} />
            </button>

            <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground in-data-ink:text-bubble-ink/70">{formatClock(playing || elapsedMs > 0 ? elapsedMs : durationMs)}</span>

            <audio {...audioProps} />
        </div>
    )
}
