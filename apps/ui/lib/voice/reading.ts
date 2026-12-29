'use client'

import { replyText, speakablePieces, spokenText, takeSentences } from '@rerun/contracts'
import { useSyncExternalStore } from 'react'

import { SpeechLine, type SpeechVoice } from './speech-player'

type ReplyMessage = Parameters<typeof replyText>[0] & { id: string }

// The reply read out loud right now, one in the whole page: how far its text was handed to the voice,
// and whether its stream is over.
type Reading = { messageId: string; line: SpeechLine; offset: number; first: boolean; finished: boolean }

let reading: Reading | null = null
let level = 0
const listeners = new Set<() => void>()
const levelListeners = new Set<() => void>()

function changed(): void {
    listeners.forEach(listener => listener())
}

function setLevel(next: number): void {
    level = next
    levelListeners.forEach(listener => listener())
}

function stopped(current: Reading): void {
    if (reading !== current) return
    reading = null
    setLevel(0)
    changed()
}

function start(messageId: string, how: SpeechVoice): Reading {
    reading?.line.close()
    const current: Reading = { messageId, offset: 0, first: true, finished: false, line: null as unknown as SpeechLine }
    current.line = new SpeechLine(how, {
        onLevel: setLevel,
        onIdle: () => {
            if (current.finished) stopped(current)
        },
        onClose: () => stopped(current),
    })
    reading = current
    changed()
    return current
}

// A reply read as it streams in: each sentence goes to the voice once whole, the rest when it is done.
// Called again with the whole reply each time it grows; another message starts a reading of its own.
export function followReply(message: ReplyMessage, done: boolean, how: SpeechVoice): void {
    const current = reading?.messageId === message.id ? reading : done ? null : start(message.id, how)
    if (!current || current.finished || !current.line.open) return
    const text = replyText(message)
    const { sentences, next } = takeSentences(text, current.offset, current.first)
    current.offset = next
    if (sentences.length) current.first = false
    sentences.flatMap(sentence => speakablePieces(sentence)).forEach(piece => current.line.say(piece))
    if (!done) return
    current.finished = true
    speakablePieces(spokenText(text.slice(current.offset))).forEach(piece => current.line.say(piece))
    current.offset = text.length
    if (current.line.idle) stopped(current)
}

// A reply already there, read from its start.
export function readReply(message: ReplyMessage, how: SpeechVoice): void {
    start(message.id, how)
    followReply(message, true, how)
}

// The chat put the reply read under its saved id once its stream was over: the reading follows it.
export function renameReading(fromId: string, toId: string): void {
    if (reading?.messageId !== fromId) return
    reading.messageId = toId
    changed()
}

export function stopReading(): void {
    const current = reading
    if (!current) return
    current.line.close()
    stopped(current)
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

function subscribeLevel(listener: () => void) {
    levelListeners.add(listener)
    return () => {
        levelListeners.delete(listener)
    }
}

export function useReadingMessageId(): string | null {
    return useSyncExternalStore(
        subscribe,
        () => reading?.messageId ?? null,
        () => null
    )
}

// How loud the reading is, 0 to 1: read only by what moves with the voice.
export function useReadingLevel(): number {
    return useSyncExternalStore(
        subscribeLevel,
        () => level,
        () => 0
    )
}
