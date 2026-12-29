'use client'

import { callVoiceFor, type SpeakReason } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useLocale } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef } from 'react'

import { useReadAloud } from '@/lib/voice/read-aloud'
import { followReply, readReply, renameReading, stopReading, useReadingMessageId } from '@/lib/voice/reading'
import type { SpeechVoice } from '@/lib/voice/speech-player'

// The voice of the app's language, the hub's when it has one for it, else the browser's own.
function useSpeechVoice(reason: SpeakReason): SpeechVoice {
    const locale = useLocale()
    return useMemo(() => ({ voice: callVoiceFor(locale, null), lang: locale, reason }), [locale, reason])
}

type ReplyReaderOptions = {
    messages: UIMessage[]
    // A reply is being written.
    busy: boolean
    // The conversation is the one on screen, and no call speaks in the page.
    listening: boolean
}

// Reads a reply out loud on demand, and every new one as it arrives once Read replies aloud is on:
// a reply that started while the conversation is on screen, never the history.
export function useReplyReader({ messages, busy, listening }: ReplyReaderOptions) {
    const readingId = useReadingMessageId()
    const autoRead = useReadAloud()
    const onDemand = useSpeechVoice('read')
    const automatic = useSpeechVoice('auto_read')
    const known = useRef<Set<string> | null>(null)
    known.current ??= new Set(messages.map(message => message.id))
    const followed = useRef<{ id: string; index: number } | null>(null)

    useEffect(() => {
        if (!busy) known.current = new Set(messages.map(message => message.id))
    }, [busy, messages])

    // The conversation leaves the screen, or a call starts: what it was reading stops with it.
    const wasListening = useRef(listening)
    useEffect(() => {
        const left = wasListening.current && !listening
        wasListening.current = listening
        if (left && readingId && messages.some(message => message.id === readingId)) stopReading()
    }, [listening, readingId, messages])

    // A reply stopped, or replaced by another reading, while it is still written is not taken up again.
    useEffect(() => {
        const was = followed.current
        if (busy && was && readingId !== was.id) known.current?.add(was.id)
    }, [busy, readingId])

    useEffect(() => {
        const index = messages.findLastIndex(message => message.role === 'assistant')
        const last = messages[index]
        const was = followed.current
        if (was && readingId === was.id && last && index === was.index && last.id !== was.id) {
            renameReading(was.id, last.id)
            followed.current = { id: last.id, index }
        }
        if (!autoRead || !listening || !last || index !== messages.length - 1) return
        if (busy && known.current?.has(last.id)) return
        if (!busy && followed.current?.id !== last.id) return
        followed.current = { id: last.id, index }
        followReply(last, !busy, automatic)
    }, [messages, busy, autoRead, listening, readingId, automatic])

    // Stable while the reply streams: the transcript's rows are memoised on what runs their actions.
    const latest = useRef({ readingId, messages, onDemand, busy })
    useEffect(() => {
        latest.current = { readingId, messages, onDemand, busy }
    })
    const toggle = useCallback((message: UIMessage) => {
        const { readingId: now, messages: shown, onDemand: how, busy: writing } = latest.current
        if (now === message.id) return stopReading()
        // The reply being written would otherwise take the voice back from the one asked for.
        if (writing) shown.forEach(({ id }) => known.current?.add(id))
        followed.current = { id: message.id, index: shown.indexOf(message) }
        readReply(message, how)
    }, [])

    return { readingId, toggle }
}
