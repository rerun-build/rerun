'use client'

import { useVoiceRecorder, type VoiceLiveState, type VoiceRecording } from '@/hooks/useVoiceRecorder'
import { transcribeVoiceRecording } from '@/lib/voice/client'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

// `held`: stopped at the length cap and kept, waiting for the person to send it or throw it away.
export type VoiceMessageStatus = 'idle' | 'starting' | 'recording' | 'held' | 'processing' | 'failed'

/** A message keeps its audio in the conversation's files; a dictation (a question on the side) only keeps its words. */
type VoiceTake = 'message' | 'dictation'

type Options = {
    /** Takes a message as it was recorded: it is kept and sent from the conversation. */
    onMessage: (recording: VoiceRecording) => void
    /** Sends the words of a dictation. A throw keeps the recording for a retry. */
    onDictation: (text: string) => void | Promise<void>
}

type Take = VoiceRecording & { take: VoiceTake }

/**
 * The composer's microphone. A message is handed over the moment it is recorded, and the field is free
 * again. A dictation is transcribed here, and kept when that fails so the person can retry it.
 */
export function useVoiceMessage({ onMessage, onDictation }: Options) {
    const t = useTranslations('chat.voice')
    const [processing, setProcessing] = useState(false)
    const [failed, setFailed] = useState(false)
    // The recording the cap stopped, until a click sends it or discards it.
    const [held, setHeld] = useState(false)
    const heldRef = useRef<Take | null>(null)
    const holdingRef = useRef<Promise<void> | null>(null)
    // Bumped by every start and discard: a stop still settling for an older take keeps nothing.
    const holdTakeRef = useRef(0)
    const pendingRef = useRef<VoiceRecording | null>(null)
    const takeRef = useRef<VoiceTake>('message')

    const onMessageRef = useRef(onMessage)
    const onDictationRef = useRef(onDictation)

    // The recorder needs to call hold() when it hits the length cap, and hold() needs the
    // recorder to stop it. The ref is what lets the two point at each other.
    const holdRef = useRef<() => void>(() => {})

    const recorder = useVoiceRecorder({
        onError: message => toast.error(message),
        onLimitReached: () => holdRef.current(),
    })

    const dictate = useCallback(
        async (recording: VoiceRecording) => {
            pendingRef.current = recording
            setFailed(false)
            setProcessing(true)
            try {
                const transcript = await transcribeVoiceRecording(recording.blob, recording.format.transcriptionFormat)
                if (!transcript) {
                    setFailed(true)
                    toast.error(t('nothingHeard'))
                    return
                }
                await onDictationRef.current(transcript)
                pendingRef.current = null
            } catch {
                setFailed(true)
                toast.error(t('voiceMessageFailed'))
            } finally {
                setProcessing(false)
            }
        },
        [t]
    )

    const handOver = useCallback(
        async ({ take, ...recording }: Take) => {
            if (take === 'dictation') return dictate(recording)
            onMessageRef.current(recording)
            setProcessing(false)
        },
        [dictate]
    )

    const { stop, cancel, start: startRecorder } = recorder

    const keep = useCallback((recording: Take | null) => {
        heldRef.current = recording
        setHeld(recording !== null)
    }, [])

    const start = useCallback(
        (take: VoiceTake = 'message') => {
            takeRef.current = take
            holdTakeRef.current++
            keep(null)
            return startRecorder()
        },
        [startRecorder, keep]
    )

    // The cap stops the recorder but never sends: what was said leaves only when the person says so (RER-1485).
    const hold = useCallback(() => {
        const holdTake = holdTakeRef.current
        holdingRef.current = (async () => {
            const recording = await stop()
            if (holdTake !== holdTakeRef.current) return
            if (recording) keep({ ...recording, take: takeRef.current })
            else toast.error(t('nothingRecorded'))
        })().finally(() => {
            holdingRef.current = null
        })
    }, [stop, keep, t])

    // Entering 'processing' before awaiting the recorder is what keeps the composer from flashing
    // back to its textarea for a frame between the last bar and the transcription.
    const finish = useCallback(async () => {
        if (holdingRef.current) await holdingRef.current
        const kept = heldRef.current
        if (kept) {
            keep(null)
            await handOver(kept)
            return
        }
        setProcessing(true)
        const recording = await stop()
        if (!recording) {
            setProcessing(false)
            toast.error(t('nothingRecorded'))
            return
        }
        await handOver({ ...recording, take: takeRef.current })
    }, [stop, handOver, t, keep])

    useEffect(() => {
        onMessageRef.current = onMessage
        onDictationRef.current = onDictation
        holdRef.current = hold
    })

    const retry = useCallback(() => {
        const pending = pendingRef.current
        if (pending) void dictate(pending)
    }, [dictate])

    const discard = useCallback(() => {
        pendingRef.current = null
        holdTakeRef.current++
        keep(null)
        setFailed(false)
        cancel()
    }, [cancel, keep])

    const status: VoiceMessageStatus = processing ? 'processing' : failed ? 'failed' : held ? 'held' : recorder.status
    // Stopped, the recorder's clock would keep running: a held recording shows the length it kept.
    const { getLiveState: recorderLiveState } = recorder
    const getLiveState = useCallback((): VoiceLiveState => (heldRef.current ? { durationMs: heldRef.current.durationMs } : recorderLiveState()), [recorderLiveState])

    return {
        status,
        stream: recorder.stream,
        getLiveState,
        start,
        finish,
        retry,
        discard,
    }
}
