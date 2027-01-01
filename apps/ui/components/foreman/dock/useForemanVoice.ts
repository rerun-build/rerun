'use client'

import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { RefusalError, useThrownText } from '@/hooks/useErrorText'
import { usePushToTalk } from '@/hooks/usePushToTalk'
import { discardKeptRecording, useKeptRecordings } from '@/hooks/useKeptRecordings'
import { useVoiceRecorder } from '@/hooks/useVoiceRecorder'
import { FOREMAN_GENERAL_UID, FOREMAN_UPLOAD_TARGET } from '@/lib/foreman/general'
import { holdOnBoard } from '@/lib/foreman/push-to-talk'
import { keepRecording, keptRecording, keptRecordings, markSending, recordingToKeep, whileOnlySender } from '@/lib/voice/kept-recordings'
import { prepareKeptRecording } from '@/lib/voice/prepare-kept-recording'
import { useForemanStore } from '@/stores/foreman.store'

type ForemanVoiceStatus = 'idle' | 'listening' | 'transcribing'

/**
 * Space held on the board records, letting go transcribes and hands the words to the Foreman as if
 * they had been typed in the pill. Only the transcript travels: the recording stays on this device, in
 * General, until its words are in the conversation.
 */
export function useForemanVoice(enabled: boolean) {
    const t = useTranslations('foreman.voice')
    const thrownText = useThrownText()
    const { userId, workspaceId, mine, inThread, draftOf } = useKeptRecordings()
    const [listening, setListening] = useState(false)
    const [transcribing, setTranscribing] = useState(false)

    // The recorder calls finish when it hits its length cap, and finish needs the recorder to stop.
    const finishRef = useRef<() => void>(() => {})
    const recorder = useVoiceRecorder({
        onError: message => {
            setListening(false)
            toast.error(message)
        },
        onLimitReached: () => finishRef.current(),
    })
    const { start, stop, cancel } = recorder

    const begin = useCallback(() => {
        setListening(true)
        useForemanStore.getState().engage()
        void start()
    }, [start])

    const leave = useCallback(
        async (id: string) => {
            if (!navigator.onLine || keptRecordings().sending.has(id)) return
            markSending(id, true)
            // Once handed over it stays on its way: the conversation drops it when its words are there.
            let handedOver = false
            try {
                await whileOnlySender(id, async () => {
                    const text = await prepareKeptRecording(id, FOREMAN_UPLOAD_TARGET)
                    if (!keptRecording(id)) return
                    if (text === null) {
                        toast.error(t('nothingHeard'))
                        discardKeptRecording(id)
                        return
                    }
                    handedOver = true
                    useForemanStore.getState().sendToForeman(text)
                })
            } catch (err) {
                // A cut network shows on the pill itself. A refusal has its reason, said once.
                if (err instanceof RefusalError) toast.error(thrownText(err, t('sendFailed')))
            } finally {
                if (!handedOver) markSending(id, false)
            }
        },
        [t, thrownText]
    )

    const finish = useCallback(async () => {
        setListening(false)
        setTranscribing(true)
        try {
            // Null when Space was let go before the microphone came up: there is nothing to send.
            const recording = await stop()
            if (!recording) return
            const kept = recordingToKeep(recording, { userId, workspaceId, conversation: FOREMAN_GENERAL_UID, keepsAudio: false, quote: null })
            await keepRecording(kept)
            await leave(kept.id)
        } finally {
            setTranscribing(false)
        }
    }, [stop, leave, userId, workspaceId])

    useEffect(() => {
        finishRef.current = () => void finish()
    })

    const abort = useCallback(() => {
        setListening(false)
        cancel()
    }, [cancel])

    usePushToTalk({ enabled: enabled && !transcribing, accepts: holdOnBoard, onStart: begin, onRelease: () => void finish(), onAbort: abort })

    // Said from the board and not out yet: the last one shows here, all of them in General.
    const waiting = mine.findLast(recording => !recording.keepsAudio && !inThread.has(recording.id))
    const waitingId = waiting?.id
    // General is read before anything is sent again: only it knows whether the words did arrive.
    useEffect(() => {
        if (waitingId) useForemanStore.getState().engage()
    }, [waitingId])

    const status: ForemanVoiceStatus = transcribing ? 'transcribing' : listening ? 'listening' : 'idle'
    return {
        status,
        stream: recorder.stream,
        kept: waiting ? { draft: draftOf(waiting), onSend: () => void leave(waiting.id), onDiscard: () => discardKeptRecording(waiting.id) } : null,
    }
}
