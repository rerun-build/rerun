import { escapeRegExp, isMeetingOngoing, type MeetingEvent } from '@rerun/contracts'
import type { MeetingPatch, MeetingRow } from '../db/repos/meetings.js'
import type { MeetingUpdate } from './events.js'

// What one thing the bot heard changes in the meeting, and what it asks of the engine: a line for the
// transcript, a word to the person when the bot waits at the door, a wake of the coworker when someone
// speaks to it, and one at the end of the call.

export type Heard = { from: string; text: string; at: string; spoken: boolean }

type Applied = {
    patch: MeetingPatch
    transcriptLine?: string
    notifyWaiting?: boolean
    heard?: Heard
    wakeEnd?: boolean
}

const clock = (at: string): string => {
    const date = new Date(at)
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(11, 16)
}

// The coworker is spoken to when its first name is said: a transcription spells names its own way, so
// the first word of its name is enough.
function mentions(text: string, name: string): boolean {
    const first = name.trim().split(/\s+/)[0]
    if (!first || first.length < 2) return false
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(first)}([^\\p{L}\\p{N}]|$)`, 'iu').test(text)
}

const withEvent = (row: MeetingRow, event: MeetingEvent): MeetingEvent[] => [...row.events, event]

export function applyUpdate(row: MeetingRow, update: MeetingUpdate, coworkerName: string): Applied {
    if (update.kind === 'transcript') {
        const line = `**${update.speaker}** (${clock(update.at)}): ${update.text}`
        return { patch: {}, transcriptLine: line, ...(isMeetingOngoing(row.state) && mentions(update.text, coworkerName) ? { heard: { from: update.speaker, text: update.text, at: update.at, spoken: true } } : {}) }
    }
    if (update.kind === 'chat') {
        // What the coworker wrote itself comes back as a chat message of the call, under its own name,
        // sometimes before its own record of it, which already wrote it down.
        if (update.from === coworkerName || row.events.some(event => event.kind === 'posted' && event.text === update.text)) return { patch: {} }
        const line = `**${update.from}** in the chat (${clock(update.at)}): ${update.text}`
        return { patch: {}, transcriptLine: line, ...(isMeetingOngoing(row.state) ? { heard: { from: update.from, text: update.text, at: update.at, spoken: false } } : {}) }
    }

    if (!isMeetingOngoing(row.state)) return { patch: {} }
    switch (update.state) {
        case 'joining':
            return { patch: {} }
        case 'waiting':
            if (row.state === 'waiting') return { patch: {} }
            return { patch: { state: 'waiting', events: withEvent(row, { at: update.at, kind: 'waiting' }) }, notifyWaiting: true }
        case 'live':
            if (row.state === 'live') return { patch: {} }
            return { patch: { state: 'live', liveAt: row.liveAt ?? update.at, events: withEvent(row, { at: update.at, kind: row.state === 'waiting' ? 'admitted' : 'joined' }) } }
        case 'ended':
            // A call that ends before the bot was ever in it is one it could not join.
            if (!row.liveAt) return { patch: { state: 'failed', endedAt: update.at, events: withEvent(row, { at: update.at, kind: 'failed' }) }, wakeEnd: true }
            return { patch: { state: 'ended', endedAt: update.at, events: withEvent(row, { at: update.at, kind: 'left' }) }, wakeEnd: true }
        case 'failed':
            // A bot that falls out of a call it sat in (it crashed, the engine restarted) ends the call: the
            // coworker still sums up what it heard. Being removed is told as such.
            if (row.liveAt && update.failure !== 'removed') return { patch: { state: 'ended', endedAt: update.at, events: withEvent(row, { at: update.at, kind: 'left' }) }, wakeEnd: true }
            return { patch: { state: 'failed', failure: update.failure ?? null, endedAt: update.at, events: withEvent(row, { at: update.at, kind: 'failed' }) }, wakeEnd: true }
    }
}
