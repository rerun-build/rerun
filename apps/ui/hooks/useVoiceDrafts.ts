'use client'

import { isVoiceDraftInThread, isVoiceDraftText, timesJustSaid, voiceDraftStanding, type MessageQuote } from '@rerun/contracts'
import type { ChatStatus, UIMessage } from 'ai'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'

import { RefusalError, useThrownText } from '@/hooks/useErrorText'
import { discardKeptRecording, useKeptRecordings, type KeptVoiceDraft } from '@/hooks/useKeptRecordings'
import type { VoiceRecording } from '@/hooks/useVoiceRecorder'
import type { UploadTarget } from '@/lib/files/upload-url'
import { dropKeptRecordings, keepRecording, keptRecording, keptRecordings, markInThread, markSending, recordingToKeep, updateKeptRecording, whileOnlySender } from '@/lib/voice/kept-recordings'
import { prepareKeptRecording } from '@/lib/voice/prepare-kept-recording'
import { findSentVoiceThread } from '@/lib/voice/sent-voice-thread'

/** What leaves the composer with a voice message: the passage it answers and the files joined to it, once they have all arrived. */
type VoiceMessageCompany = { quote: MessageQuote | null; attachments: () => Promise<string[]> }

export type VoiceDrafts = {
    drafts: KeptVoiceDraft[]
    keep: (recording: VoiceRecording, company: VoiceMessageCompany) => void
    send: (id: string) => void
    discard: (id: string) => void
    /** The engine handed this text back: true when it is a kept recording, which waits in the conversation again. */
    takeBack: (text: string) => boolean
    /** Called as a text leaves: false when it is words kept from an earlier try that had arrived after all. */
    handOver: (text: string) => boolean
}

type VoiceDraftsOptions = {
    /** Its session, or the tab of a conversation that has none yet. */
    conversation: string
    /** The tab a conversation was born in: what was kept there before it had a session follows it. */
    bornIn?: string
    /** A "New conversation" nobody has written in, which the hub knows nothing of yet. */
    unwritten?: boolean
    /** The coworker of a new conversation that has no session: an earlier try may have opened one this page never heard of. */
    newThreadOf?: string
    /** Its tab becomes the thread an earlier try opened. */
    adoptThread?: (sessionId: string, title: string) => void
    target: UploadTarget
    messages: readonly UIMessage[]
    status: ChatStatus
    /** The conversation was read back: before that, what it already holds is unknown. */
    read: boolean
    queued: readonly { text: string }[]
    /** Sends a message, or lines it up behind the run in flight. */
    deliver: (text: string) => void
}

const NO_DRAFTS: KeptVoiceDraft[] = []

/**
 * The voice messages of a conversation that have not left yet. Each is on this device before anything is
 * tried, and only goes once its message is out for good: queued, being answered, or read back from the
 * conversation. A send cut in between leaves it here, and one that did arrive is not offered twice.
 */
export function useVoiceDrafts({ conversation, bornIn, unwritten, newThreadOf, adoptThread, target, messages, status, read, queued, deliver }: VoiceDraftsOptions): VoiceDrafts {
    const t = useTranslations('chat.voice')
    const thrownText = useThrownText()
    const { userId, workspaceId, mine, draftOf } = useKeptRecordings()

    // One whose page closed before its new conversation had a name is found by its audio, once that conversation is read.
    const here = useMemo(() => mine.filter(recording => recording.conversation === conversation || recording.conversation === bornIn || (recording.keepsAudio && isVoiceDraftInThread(recording, messages))), [mine, conversation, bornIn, messages])
    const standings = useMemo(() => new Map(here.map(recording => [recording.id, voiceDraftStanding(recording, { messages, queued, status })])), [here, messages, queued, status])

    const handOver = useCallback(
        (text: string) => {
            const { kept, sending } = keptRecordings()
            const spoken = kept.find(({ id, keepsAudio, transcript }) => !keepsAudio && sending.has(id) && transcript?.trim() === text.trim())
            if (!spoken) return true
            if (voiceDraftStanding(spoken, { messages, queued, status }) !== 'waiting') return false
            void updateKeptRecording(spoken.id, { saidBefore: timesJustSaid(messages, text) })
            return true
        },
        [messages, queued, status]
    )

    const outletRef = useRef({ deliver, handOver, newThreadOf, adoptThread })
    // The conversation a message would go to now, null once the chat is gone.
    const onScreenRef = useRef<{ keys: (string | undefined)[]; read: boolean } | null>(null)
    useEffect(() => {
        outletRef.current = { deliver, handOver, newThreadOf, adoptThread }
        onScreenRef.current = { keys: [conversation, bornIn], read }
    })
    useEffect(
        () => () => {
            onScreenRef.current = null
        },
        []
    )

    // Handed to the chat and not seen in the conversation yet: still on its way.
    const handedRef = useRef(new Set<string>())
    // Their message is on screen but never reached the hub: only the conversation read again can tell.
    const failedRef = useRef(new Set<string>())
    // Ready to leave while another conversation was on screen: they go once theirs is back.
    const interruptedRef = useRef(new Set<string>())
    useEffect(() => {
        const handed = handedRef.current
        const failed = failedRef.current
        return () => {
            handed.forEach(id => markSending(id, false))
            handed.clear()
            failed.clear()
        }
    }, [conversation])

    useEffect(() => {
        for (const { id } of here.filter(recording => recording.conversation !== conversation)) void updateKeptRecording(id, { conversation })
    }, [here, conversation])

    useEffect(() => {
        if (!read) return
        const gone = new Set<string>()
        for (const [id, standing] of standings) {
            markInThread(id, standing !== 'waiting')
            if (standing === 'waiting') failedRef.current.delete(id)
            if (standing === 'failed') failedRef.current.add(id)
            if (standing === 'out' && !failedRef.current.has(id)) gone.add(id)
            if (standing === 'failed' || (status === 'error' && handedRef.current.has(id))) {
                handedRef.current.delete(id)
                markSending(id, false)
            }
        }
        if (gone.size === 0) return
        gone.forEach(id => handedRef.current.delete(id))
        void dropKeptRecordings(({ id }) => gone.has(id))
    }, [standings, status, read])

    const leave = useCallback(
        async (id: string) => {
            if (!navigator.onLine) return markSending(id, false)
            markSending(id, true)
            try {
                await whileOnlySender(id, async () => {
                    const triedBefore = keptRecording(id)?.mayHaveLeft
                    const text = await prepareKeptRecording(id, target)
                    const recording = keptRecording(id)
                    if (!recording) return
                    if (text === null) return void toast.error(t('nothingHeard'))
                    const { newThreadOf: coworker } = outletRef.current
                    const sentIn = triedBefore && coworker ? await findSentVoiceThread(coworker, recording) : null
                    const onScreen = onScreenRef.current
                    if (sentIn) return void (onScreen && outletRef.current.adoptThread?.(sentIn.id, sentIn.title))
                    if (onScreen && !(onScreen.read && onScreen.keys.includes(recording.conversation))) return void interruptedRef.current.add(id)
                    if (!outletRef.current.handOver(text)) return
                    if (onScreen) handedRef.current.add(id)
                    outletRef.current.deliver(text)
                })
            } catch (err) {
                // A cut network shows on the message itself. A refusal has its reason, said once.
                if (err instanceof RefusalError) toast.error(thrownText(err, t('voiceMessageFailed')))
            } finally {
                if (!handedRef.current.has(id)) markSending(id, false)
            }
        },
        [target, t, thrownText]
    )

    useEffect(() => {
        if (!read) return
        for (const { id } of here) if (interruptedRef.current.delete(id)) void leave(id)
    }, [here, read, leave])

    const keep = useCallback(
        async (recording: VoiceRecording, { quote, attachments }: VoiceMessageCompany) => {
            const kept = recordingToKeep(recording, { userId, workspaceId, conversation, keepsAudio: true, quote, unwritten })
            markSending(kept.id, true)
            await keepRecording(kept)
            try {
                const paths = await attachments()
                if (paths.length > 0) await updateKeptRecording(kept.id, { attachments: paths })
            } catch (err) {
                markSending(kept.id, false)
                toast.error(thrownText(err, t('voiceMessageFailed')))
                return
            }
            await leave(kept.id)
        },
        [userId, workspaceId, conversation, unwritten, leave, t, thrownText]
    )

    const send = useCallback(
        (id: string) => {
            if (!keptRecordings().sending.has(id)) void leave(id)
        },
        [leave]
    )

    const takeBack = useCallback((text: string) => {
        const back = keptRecordings().kept.find(recording => isVoiceDraftText(recording, text))
        if (!back) return false
        handedRef.current.delete(back.id)
        markSending(back.id, false)
        return true
    }, [])

    const drafts = useMemo(() => {
        // Only one handed over before may already be in a conversation still being read.
        const waiting = here.filter(({ id, mayHaveLeft }) => (read || !mayHaveLeft) && standings.get(id) === 'waiting')
        return waiting.length > 0 ? waiting.map(draftOf) : NO_DRAFTS
    }, [read, here, standings, draftOf])

    return useMemo(() => ({ drafts, keep, send, discard: discardKeptRecording, takeBack, handOver }), [drafts, keep, send, takeBack, handOver])
}
