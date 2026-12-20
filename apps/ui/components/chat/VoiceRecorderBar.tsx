'use client'

import { Shimmer } from '@/components/ai-elements/shimmer'
import { LiveWaveform } from '@/components/ui/live-waveform'
import type { VoiceLiveState } from '@/hooks/useVoiceRecorder'
import { recordingCountdownMs } from '@rerun/contracts'
import { formatClock } from '@rerun/i18n/format'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

const REFRESH_MS = 50

/**
 * `processing` is the composer sending a voice message, `transcribing` an answer being turned into
 * words: the first says nothing while it works, the second says so. `held` is a recording the length
 * cap stopped, waiting to be sent.
 */
type VoiceRecorderBarStatus = 'starting' | 'recording' | 'held' | 'processing' | 'transcribing' | 'failed'

// The composer's bar stands on its own above the dock; the answer one sits in the row the textarea
// was in, so it carries no padding and no height of its own.
const SIZES = {
    composer: { box: 'min-h-16 w-full gap-3 px-3 py-2', waveform: 48, startingLabel: 'waitingForMicrophone' },
    answer: { box: 'min-h-7 min-w-0 flex-1 gap-2', waveform: 24, startingLabel: 'microphone' },
} as const

type VoiceRecorderBarProps = {
    status: VoiceRecorderBarStatus
    /** The recorder's own microphone, so the waveform draws off it instead of opening a second one. */
    stream: MediaStream | null
    getLiveState: () => VoiceLiveState
    size?: keyof typeof SIZES
    /** The caller holds the recording at the length cap: the last stretch counts down to it. */
    countsDown?: boolean
}

/**
 * Replaces the field a recording is made from: the composer's textarea, or a question's answer row.
 * The timer is polled here rather than pushed down as props: at 20 reads a second, driving it from
 * the chat's own state would re-render the whole conversation.
 */
export function VoiceRecorderBar({ status, stream, getLiveState, size = 'composer', countsDown = false }: VoiceRecorderBarProps) {
    const t = useTranslations('chat.voice')
    const [durationMs, setDurationMs] = useState(0)
    const layout = SIZES[size]

    useEffect(() => {
        if (status !== 'recording') return
        const id = setInterval(() => setDurationMs(getLiveState().durationMs), REFRESH_MS)
        return () => clearInterval(id)
    }, [status, getLiveState])

    if (status === 'failed') {
        return (
            <div className={cn('flex items-center gap-2 text-sm', layout.box)}>
                <span className="text-destructive">{t('sendFailed')}</span>
                <span className="text-muted-foreground">{t('sendFailedHint')}</span>
            </div>
        )
    }

    const recording = status === 'recording'
    // Without the recorder's stream the waveform would open a microphone of its own: it idles instead.
    const hearing = recording && stream !== null
    // The last stretch counts down to the cap, where the recording stops and waits for a click (RER-1485).
    const countdownMs = recording && countsDown ? recordingCountdownMs(durationMs) : null
    const clockMs = status === 'held' ? getLiveState().durationMs : durationMs

    return (
        <div className={cn('flex items-center', layout.box)}>
            <div className="min-w-0 flex-1">
                <LiveWaveform active={hearing} processing={!hearing && status !== 'held'} stream={stream ?? undefined} mode="static" height={layout.waveform} barWidth={3} barGap={1} barRadius={1.5} className="w-full text-foreground" />
            </div>
            {(recording || status === 'held') && (
                <div className="flex shrink-0 items-center gap-1.5">
                    {recording && <span className="size-1.5 animate-pulse rounded-full bg-destructive" />}
                    <span data-slot="voice-clock" className={cn('font-mono text-xs tabular-nums transition-colors duration-(--motion-fast) ease-standard', countdownMs === null ? 'text-muted-foreground' : 'text-warning')}>
                        {formatClock(countdownMs ?? clockMs)}
                    </span>
                </div>
            )}
            {status === 'starting' && (
                <Shimmer as="span" className="shrink-0 text-xs">
                    {t(layout.startingLabel)}
                </Shimmer>
            )}
            {status === 'transcribing' && (
                <Shimmer as="span" className="shrink-0 text-xs">
                    {t('transcribing')}
                </Shimmer>
            )}
        </div>
    )
}
