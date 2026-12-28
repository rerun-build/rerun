import { appendVoiceMarker, buildVoiceMarker, MAX_RECORDING_MS } from '@rerun/contracts'
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Platform } from 'react-native'

import { takeMicrophone } from '@/lib/microphone'

// `held`: stopped at the length cap and kept, waiting for the person to send it or throw it away.
export type VoiceMessageStatus = 'idle' | 'starting' | 'recording' | 'held' | 'processing' | 'failed'

export type VoiceMessageError = 'silent' | 'sendFailed'

// What a recording needs from its conversation to leave: a place for the audio, what was said, the send.
export type VoiceSender = {
    /** Absent when the voice is a dictation: nothing is kept, and `send` gets the bare transcript. */
    upload?: (uri: string) => Promise<string>
    transcribe: (uri: string) => Promise<string>
    send: (text: string) => Promise<void>
}

export type VoiceLiveState = { level: number; durationMs: number }

// `sender`: the one a dictation started with, so leaving the side mode mid-take never turns the question into a message.
type Recording = { uri: string; durationMs: number; levels: number[]; path?: string; sender?: VoiceSender }

const SAMPLE_MS = 50
// Metering is in dBFS: speech sits roughly between -55 (quiet room) and -5 (close and loud).
const FLOOR_DB = -55
const RANGE_DB = 50

function levelOf(metering: number | undefined) {
    if (metering === undefined) return 0
    return Math.min(1, Math.max(0, (metering - FLOOR_DB) / RANGE_DB))
}

// The composer's voice message, as on the web: record, upload the audio next to the conversation's
// files while it is transcribed, then send the transcript with the marker that turns the bubble back
// into a player. A recording that fails on its way out is kept for a retry.
export function useVoiceMessage(sender: VoiceSender | undefined) {
    const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true })
    const [status, setStatus] = useState<VoiceMessageStatus>('idle')
    const [error, setError] = useState<VoiceMessageError | null>(null)
    const levelsRef = useRef<number[]>([])
    const liveRef = useRef<VoiceLiveState>({ level: 0, durationMs: 0 })
    const pendingRef = useRef<Recording | null>(null)
    const senderRef = useRef(sender)
    const holdRef = useRef<() => void>(() => {})
    // The recording the cap stopped, until a tap sends it or discards it.
    const heldRef = useRef<Recording | null>(null)
    // Bumped by every start, stop and discard: an await that wakes up to a newer one gives up.
    const takeRef = useRef(0)
    const dictationRef = useRef<VoiceSender | undefined>(undefined)
    // Lets go of the microphone the take was pointed at, once the recorder has stopped.
    const releaseMicrophoneRef = useRef<() => void>(() => {})

    const process = useCallback(async (recording: Recording) => {
        const current = recording.sender ?? senderRef.current
        if (!current) return
        pendingRef.current = recording
        setError(null)
        setStatus('processing')
        try {
            const upload = current.upload
            // A retry after a failed transcription reuses the file already uploaded instead of leaving an orphan copy.
            const [path, transcript] = await Promise.all([
                upload
                    ? (recording.path ??
                      upload(recording.uri).then(uploaded => {
                          recording.path = uploaded
                          return uploaded
                      }))
                    : null,
                current.transcribe(recording.uri),
            ])
            if (!transcript.trim()) {
                setError('silent')
                setStatus('failed')
                return
            }
            await current.send(path === null ? transcript.trim() : appendVoiceMarker(transcript, buildVoiceMarker({ src: path, durationMs: recording.durationMs, levels: recording.levels })))
            pendingRef.current = null
            setStatus('idle')
        } catch {
            setError('sendFailed')
            setStatus('failed')
        }
    }, [])

    const stopRecorder = useCallback(async () => {
        await recorder.stop()
        releaseMicrophoneRef.current()
        await setAudioModeAsync({ allowsRecording: false })
        return recorder.uri
    }, [recorder])

    // Entering 'processing' before awaiting the recorder keeps the composer from flashing back to its
    // text field for a frame between the last bar and the transcription.
    const finish = useCallback(async () => {
        const held = heldRef.current
        if (held) {
            heldRef.current = null
            await process(held)
            return
        }
        const take = ++takeRef.current
        setStatus('processing')
        const uri = await stopRecorder()
        if (take !== takeRef.current) return
        if (!uri) {
            setStatus('idle')
            return
        }
        await process({ uri, durationMs: liveRef.current.durationMs, levels: levelsRef.current, sender: dictationRef.current })
    }, [stopRecorder, process])

    // The cap stops the recorder but never sends: what was said leaves only when the person says so (RER-1485).
    const hold = useCallback(async () => {
        const take = ++takeRef.current
        const uri = await stopRecorder()
        if (take !== takeRef.current) return
        if (!uri) {
            setStatus('idle')
            return
        }
        heldRef.current = { uri, durationMs: liveRef.current.durationMs, levels: levelsRef.current, sender: dictationRef.current }
        liveRef.current = { level: 0, durationMs: liveRef.current.durationMs }
        setStatus('held')
    }, [stopRecorder])

    useEffect(() => {
        senderRef.current = sender
        holdRef.current = () => void hold()
    })

    useEffect(() => () => releaseMicrophoneRef.current(), [])

    // A screen that goes dark sends the app to the background: Android silences its microphone and
    // expo-audio pauses the recorder until it comes back, so what is said meanwhile is lost (RER-1088).
    const keepAwakeTag = `voice-message-${useId()}`
    useEffect(() => {
        if (status !== 'recording') return
        activateKeepAwakeAsync(keepAwakeTag).catch(() => {})
        return () => void deactivateKeepAwake(keepAwakeTag).catch(() => {})
    }, [status, keepAwakeTag])

    useEffect(() => {
        if (status !== 'recording') return
        const timer = setInterval(() => {
            const { metering, durationMillis } = recorder.getStatus()
            const level = levelOf(metering)
            levelsRef.current.push(level)
            liveRef.current = { level, durationMs: durationMillis }
            if (durationMillis >= MAX_RECORDING_MS) {
                clearInterval(timer)
                holdRef.current()
            }
        }, SAMPLE_MS)
        return () => clearInterval(timer)
    }, [status, recorder])

    const start = useCallback(async () => {
        const take = ++takeRef.current
        heldRef.current = null
        dictationRef.current = senderRef.current && !senderRef.current.upload ? senderRef.current : undefined
        setStatus('starting')
        const { granted } = await requestRecordingPermissionsAsync()
        if (!granted) {
            setStatus('idle')
            return false
        }
        // iOS has the audio background mode, so a locked screen no longer pauses the recorder. Android would
        // need a recording foreground service: the screen staying on is what keeps it going there.
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: Platform.OS === 'ios' })
        await recorder.prepareToRecordAsync()
        // After the prepare: Android points the recorder itself at the microphone, so it has to exist.
        releaseMicrophoneRef.current = await takeMicrophone(recorder)
        if (take !== takeRef.current) {
            releaseMicrophoneRef.current()
            await setAudioModeAsync({ allowsRecording: false })
            return false
        }
        recorder.record()
        levelsRef.current = []
        liveRef.current = { level: 0, durationMs: 0 }
        setStatus('recording')
        return true
    }, [recorder])

    const retry = useCallback(() => {
        const pending = pendingRef.current
        if (pending) void process(pending)
    }, [process])

    const discard = useCallback(async () => {
        takeRef.current++
        const wasRecording = status === 'recording'
        pendingRef.current = null
        heldRef.current = null
        setError(null)
        setStatus('idle')
        if (wasRecording) await stopRecorder()
    }, [status, stopRecorder])

    const getLiveState = useCallback(() => liveRef.current, [])

    return { status, error, getLiveState, start, finish, retry, discard }
}
