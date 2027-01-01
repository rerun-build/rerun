import { decodePeaks, encodePeaks, isVoiceDraftInThread, prepareVoiceDraft, VOICE_DRAFT_PATIENCE_MS, voiceDraftStanding, type MessageQuote, type VoiceDraftConversation } from '@rerun/contracts'
import { randomUUID } from 'expo-crypto'
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { ApiError, type Caller } from '@/api/client'
import type { FileOwner } from '@/api/files'
import { transcribeRecording, uploadVoiceRecording } from '@/api/uploads'
import { useAuth } from '@/auth/AuthProvider'
import { dropKeptRecordings, keepRecording, keptAudioUri, keptRecording, keptRecordings, markSending, subscribeKeptRecordings, updateKeptRecording } from '@/data/voice-drafts'

import { findSentVoiceThread } from './sent-voice-thread'

export type RecordedVoice = { uri: string; durationMs: number; levels: number[] }

/** What leaves the composer with a voice message: the passage it answers and the files joined to it, once they have all arrived. */
export type VoiceMessageCompany = { quote: MessageQuote | null; attachments: () => Promise<string[]> }

/** `unsure`: an earlier try may have arrived, and only the hub's copy of the conversation can tell. Sent before, it could be said twice. */
export type KeptVoiceDraft = { id: string; uri: string; durationMs: number; peaks: number[]; state: 'ready' | 'sending'; unsure: boolean }

/** How long before the conversation is read again for a message that waits on it: its first read may have died with the network. */
const REREAD_MS = 5_000

type VoiceDraftsOptions = VoiceDraftConversation & {
    /** The coworker's session, or its new conversation that has none yet. */
    conversation: string
    /** Where a General keeps what was said before it had a session: its screen may open again on the session without having seen it born. */
    bornIn?: string
    /** The coworker of a new conversation that has no session: an earlier try may have opened one this screen never heard of. */
    newThreadOf?: string
    openThread?: (sessionId: string) => void
    caller: Caller | null
    owner: FileOwner
    /** The conversation is on screen, from the hub or from the phone. */
    shown: boolean
    /** The hub's own copy of the conversation was read: only that tells whether a message reached it. */
    read: boolean
    /** Reads the hub's copy again. */
    reread: () => Promise<unknown>
    /** Sends a message, or lines it up behind the run in flight. */
    deliver: (text: string) => void
}

/** The message a kept recording leaves as, once the network gave what was missing of it (`prepareVoiceDraft`). */
async function prepare(id: string, caller: Caller, owner: FileOwner): Promise<string | null> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), VOICE_DRAFT_PATIENCE_MS)
    const uri = keptAudioUri(id)
    try {
        return await prepareVoiceDraft({
            read: () => keptRecording(id),
            keep: change => updateKeptRecording(id, change),
            upload: () => uploadVoiceRecording(caller, owner, uri, controller.signal),
            transcribe: async () => (await transcribeRecording(caller, uri, controller.signal)).trim(),
        })
    } finally {
        clearTimeout(timer)
    }
}

/**
 * The web's `useVoiceDrafts`: the voice messages of a conversation that have not left yet, on the phone
 * before anything is tried and let go only once their message is out for good.
 */
export function useVoiceDrafts({ conversation, bornIn, newThreadOf, openThread, caller, owner, messages, queued, status, shown, read, reread, deliver }: VoiceDraftsOptions) {
    const t = useTranslations('mobileChat.voice')
    const { me } = useAuth()
    const userId = me?.user.id
    const workspaceId = me?.workspace.id
    const { kept, sending } = useSyncExternalStore(subscribeKeptRecordings, keptRecordings)

    // One whose app closed before its new conversation had a name is found by its audio, once that conversation is read.
    const mine = useMemo(
        () => kept.filter(recording => recording.userId === userId && recording.workspaceId === workspaceId && (recording.conversation === conversation || recording.conversation === bornIn || isVoiceDraftInThread(recording, messages))),
        [kept, userId, workspaceId, conversation, bornIn, messages]
    )
    const standings = useMemo(() => new Map(mine.map(recording => [recording.id, voiceDraftStanding(recording, { messages, queued, status })])), [mine, messages, queued, status])

    const latest = useRef({ caller, owner, newThreadOf, openThread, reread, deliver })
    useEffect(() => {
        latest.current = { caller, owner, newThreadOf, openThread, reread, deliver }
    })
    const onScreen = useRef(true)
    // Handed to the chat and not seen in the conversation yet: still on its way.
    const handed = useRef(new Set<string>())
    // Their message is on screen but never reached the hub: only the conversation opened again can tell.
    const failed = useRef(new Set<string>())
    useEffect(() => {
        const leaving = handed.current
        onScreen.current = true
        return () => {
            onScreen.current = false
            leaving.forEach(id => markSending(id, false))
            leaving.clear()
        }
    }, [])

    // A new conversation takes what was kept in it along to the session its first message opens.
    const before = useRef(conversation)
    useEffect(() => {
        const from = before.current
        before.current = conversation
        if (from === conversation) return
        for (const recording of keptRecordings().kept) if (recording.conversation === from && recording.userId === userId && recording.workspaceId === workspaceId) updateKeptRecording(recording.id, { conversation })
    }, [conversation, userId, workspaceId])
    useEffect(() => {
        for (const recording of mine) if (recording.conversation !== conversation) updateKeptRecording(recording.id, { conversation })
    }, [mine, conversation])

    useEffect(() => {
        if (!read) return
        const gone = new Set<string>()
        for (const [id, standing] of standings) {
            if (standing === 'waiting') failed.current.delete(id)
            if (standing === 'failed') failed.current.add(id)
            if (standing === 'out' && !failed.current.has(id)) gone.add(id)
            if (status === 'error' && handed.current.delete(id)) markSending(id, false)
        }
        gone.forEach(id => handed.current.delete(id))
        dropKeptRecordings(({ id }) => gone.has(id))
    }, [standings, status, read])

    const leave = useCallback(
        async (id: string) => {
            const { caller: from, owner: to } = latest.current
            if (!from) return markSending(id, false)
            markSending(id, true)
            try {
                const triedBefore = keptRecording(id)?.mayHaveLeft
                const text = await prepare(id, from, to)
                const recording = keptRecording(id)
                if (!recording) return
                if (text === null) return Alert.alert(t('silent'))
                const { newThreadOf: coworker } = latest.current
                const sentIn = triedBefore && coworker ? await findSentVoiceThread(from, coworker, recording) : null
                if (sentIn) {
                    if (onScreen.current) latest.current.openThread?.(sentIn)
                    return
                }
                if (onScreen.current) handed.current.add(id)
                latest.current.deliver(text)
            } catch (error) {
                // A cut network shows on the message itself. A refusal has its reason, said once.
                if (error instanceof ApiError) Alert.alert(t('sendFailed'), error.message)
            } finally {
                if (!handed.current.has(id)) markSending(id, false)
            }
        },
        [t]
    )

    const keep = useCallback(
        async ({ uri, durationMs, levels }: RecordedVoice, { quote, attachments }: VoiceMessageCompany) => {
            if (userId === undefined || workspaceId === undefined) return
            const id = randomUUID()
            keepRecording({ id, userId, workspaceId, conversation, createdAt: Date.now(), durationMs, peaks: decodePeaks(encodePeaks(levels)), keepsAudio: true, attachments: [], quote }, uri)
            markSending(id, true)
            try {
                const paths = await attachments()
                if (paths.length > 0) updateKeptRecording(id, { attachments: paths })
            } catch {
                markSending(id, false)
                return
            }
            await leave(id)
        },
        [userId, workspaceId, conversation, leave]
    )

    const drafts = useMemo<KeptVoiceDraft[]>(
        () => (shown ? mine.filter(({ id }) => standings.get(id) === 'waiting').map(({ id, durationMs, peaks, mayHaveLeft }) => ({ id, uri: keptAudioUri(id), durationMs, peaks: [...peaks], state: sending.has(id) ? 'sending' : 'ready', unsure: !read && !!mayHaveLeft })) : []),
        [shown, read, mine, standings, sending]
    )

    // A reply being written reads the conversation itself once it ends, and a read that lands before then leaves the screen as it is.
    const heldBack = drafts.some(({ unsure }) => unsure) && status !== 'submitted' && status !== 'streaming'
    useEffect(() => {
        if (!heldBack) return
        const timer = setInterval(() => void latest.current.reread(), REREAD_MS)
        return () => clearInterval(timer)
    }, [heldBack])

    return useMemo(
        () => ({
            drafts,
            keep: (recording: RecordedVoice, company: VoiceMessageCompany) => void keep(recording, company),
            send: (id: string) => {
                if (keptRecordings().sending.has(id) || drafts.some(draft => draft.id === id && draft.unsure)) return
                void leave(id)
            },
            discard: (id: string) => dropKeptRecordings(recording => recording.id === id),
        }),
        [drafts, keep, leave]
    )
}
