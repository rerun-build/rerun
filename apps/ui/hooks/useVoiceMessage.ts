'use client'

import type { UploadTarget } from '@/lib/files/upload-url'
import { useVoiceRecorder, type VoiceLiveState, type VoiceRecording } from '@/hooks/useVoiceRecorder'
import { transcribeVoiceRecording, uploadVoiceRecording } from '@/lib/voice/client'
import { appendVoiceMarker, buildVoiceMarker } from '@/lib/voice/marker'
import { nanoid } from 'nanoid'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

// `held`: stopped at the length cap and kept, waiting for the person to send it or throw it away.
export type VoiceMessageStatus = 'idle' | 'starting' | 'recording' | 'held' | 'processing' | 'failed'

/** A message keeps its audio in the conversation's files; a dictation (a question on the side) only keeps its words. */
export type VoiceTake = 'message' | 'dictation'

type Options = {
    target: UploadTarget
    dir: string
    /**
     * Sends the transcript, with the marker that turns the bubble back into a player for a message,
     * bare for a dictation. A throw keeps the recording for a retry.
     */
    onSend: (text: string, take: VoiceTake) => void | Promise<void>
}

// Kept apart from the attachment path: a voice message uploads once, on its way out, and has no
// chip to show progress in, so a plain fetch is enough where attachments need XHR.
type Pending = VoiceRecording & { take: VoiceTake; path?: string }

/**
 * The composer's voice message: record, upload the audio next to the conversation's files, transcribe it,
 * and send the transcript with the marker pointing back at the audio. A recording that fails to
 * upload or transcribe is kept so the user can retry rather than lose what they said.
 */
export function useVoiceMessage({ target, dir, onSend }: Options) {
    const t = useTranslations('chat.voice')
    const [processing, setProcessing] = useState(false)
    const [failed, setFailed] = useState(false)
    // The recording the cap stopped, until a click sends it or discards it.
    const [held, setHeld] = useState(false)
    const heldRef = useRef<Pending | null>(null)
    const holdingRef = useRef<Promise<void> | null>(null)
    // Bumped by every start and discard: a stop still settling for an older take keeps nothing.
    const holdTakeRef = useRef(0)
    const pendingRef = useRef<Pending | null>(null)
    const takeRef = useRef<VoiceTake>('message')

    const onSendRef = useRef(onSend)

    // The recorder needs to call hold() when it hits the length cap, and hold() needs the
    // recorder to stop it. The ref is what lets the two point at each other.
    const holdRef = useRef<() => void>(() => {})

    const recorder = useVoiceRecorder({
        onError: message => toast.error(message),
        onLimitReached: () => holdRef.current(),
    })

    const process = useCallback(
        async (recording: Pending) => {
            pendingRef.current = recording
            setFailed(false)
            setProcessing(true)
            try {
                const name = `${Date.now().toString(36)}-${nanoid(6)}-voice.${recording.format.extension}`
                // A retry after a failed transcription reuses the file already in the workspace
                // instead of leaving an orphan copy behind.
                const keepsAudio = recording.take === 'message'
                const [path, transcript] = await Promise.all([
                    keepsAudio ? (recording.path ?? uploadVoiceRecording({ target, dir, name, blob: recording.blob })) : undefined,
                    transcribeVoiceRecording(recording.blob, recording.format.transcriptionFormat),
                ])
                pendingRef.current = { ...recording, path }

                if (!transcript) {
                    setFailed(true)
                    toast.error(t('nothingHeard'))
                    return
                }

                const text = path ? appendVoiceMarker(transcript, buildVoiceMarker({ src: path, durationMs: recording.durationMs, levels: recording.levels })) : transcript
                await onSendRef.current(text, recording.take)
                pendingRef.current = null
            } catch {
                setFailed(true)
                toast.error(t('voiceMessageFailed'))
            } finally {
                setProcessing(false)
            }
        },
        [target, dir, t]
    )

    const { stop, cancel, start: startRecorder } = recorder

    const keep = useCallback((recording: Pending | null) => {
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
            await process(kept)
            return
        }
        setProcessing(true)
        const recording = await stop()
        if (!recording) {
            setProcessing(false)
            toast.error(t('nothingRecorded'))
            return
        }
        await process({ ...recording, take: takeRef.current })
    }, [stop, process, t, keep])

    useEffect(() => {
        onSendRef.current = onSend
        holdRef.current = hold
    })

    const retry = useCallback(() => {
        const pending = pendingRef.current
        if (pending) void process(pending)
    }, [process])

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
