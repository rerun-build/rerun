import { describe, expect, it } from 'vitest'
import { meetingNeedsMachineOf, startedMeetingOf } from './chat-tool-cards.js'
import { isMeetingPlanned, isMeetingSettled, meetingFailureSchema, meetingOfStarted, meetingProviderOf, meetingStepTone, type Meeting } from './meeting.js'

describe('meetingProviderOf', () => {
    it('knows the call links of Google Meet, Zoom and Teams, and nothing else', () => {
        expect(meetingProviderOf('https://meet.google.com/abc-defg-hij')).toBe('meet')
        expect(meetingProviderOf('https://us02web.zoom.us/j/8312345678?pwd=x')).toBe('zoom')
        expect(meetingProviderOf('https://teams.microsoft.com/l/meetup-join/19%3ameeting')).toBe('teams')
        expect(meetingProviderOf('https://teams.live.com/meet/9312')).toBe('teams')
        expect(meetingProviderOf('http://meet.google.com/abc-defg-hij')).toBeNull()
        expect(meetingProviderOf('https://meet.google.com.evil.io/abc')).toBeNull()
        expect(meetingProviderOf('https://notzoom.us/j/1')).toBeNull()
        expect(meetingProviderOf('not a link')).toBeNull()
    })

    it('knows a Zoom call by its number only', () => {
        expect(meetingProviderOf('https://app.zoom.us/wc/8312345678/join?pwd=x')).toBe('zoom')
        expect(meetingProviderOf('https://app.zoom.us/wc/join/8312345678')).toBe('zoom')
        expect(meetingProviderOf('https://zoomgov.com/j/1612345678')).toBe('zoom')
        expect(meetingProviderOf('https://zoom.us/my/ava.martin')).toBeNull()
        expect(meetingProviderOf('https://us05web.zoom.us/s/8312345678')).toBeNull()
        expect(meetingProviderOf('https://zoom.us/pricing')).toBeNull()
    })
})

describe('startedMeetingOf', () => {
    const part = (output: unknown, state = 'output-available') => ({ type: 'tool-join_meeting', toolName: 'join_meeting', state, output })

    it('reads the meeting a coworker was sent into', () => {
        expect(startedMeetingOf(part({ status: 'joining', meetingId: 'm1', agentId: 'a1', provider: 'meet', title: 'Weekly', url: 'https://meet.google.com/abc-defg-hij' }))).toEqual({
            meetingId: 'm1',
            agentId: 'a1',
            provider: 'meet',
            title: 'Weekly',
            url: 'https://meet.google.com/abc-defg-hij',
        })
        expect(startedMeetingOf(part({ status: 'joining', meetingId: 'm1', agentId: 'a1', provider: 'meet', title: 'Weekly', url: 'https://meet.google.com/abc-defg-hij', joinAt: '2026-12-18T09:00:00.000Z' }))?.joinAt).toBe('2026-12-18T09:00:00.000Z')
    })

    it('leaves a refusal, a call still running and an unknown provider to the plain step', () => {
        expect(startedMeetingOf(part({ status: 'refused', error: 'busy' }))).toBeNull()
        expect(startedMeetingOf(part(undefined, 'input-available'))).toBeNull()
        expect(startedMeetingOf(part({ status: 'joining', meetingId: 'm1', agentId: 'a1', provider: 'webex', url: 'https://x.webex.com/1' }))).toBeNull()
    })
})

describe('meetingNeedsMachineOf', () => {
    const part = (output: unknown) => ({ type: 'tool-join_meeting', toolName: 'join_meeting', state: 'output-available', output })

    it('reads the machine a call needs, and nothing from another answer', () => {
        expect(meetingNeedsMachineOf(part({ status: 'needs_machine', requiredSize: 'medium' }))).toEqual({ requiredSize: 'medium' })
        expect(meetingNeedsMachineOf(part({ status: 'needs_machine', requiredSize: 'huge' }))).toBeNull()
        expect(meetingNeedsMachineOf(part({ status: 'joining', meetingId: 'm1' }))).toBeNull()
    })
})

describe('the chat card of a call', () => {
    const started = { meetingId: 'm1', agentId: 'a1', provider: 'zoom' as const, title: 'Weekly', url: 'https://zoom.us/j/1' }
    const meeting = (patch: Partial<Meeting>): Meeting => ({ ...meetingOfStarted(started), ...patch })

    it('shows a call it has not read yet as joining', () => {
        expect(meetingOfStarted(started)).toEqual({ id: 'm1', agentId: 'a1', provider: 'zoom', title: 'Weekly', url: 'https://zoom.us/j/1', state: 'joining', events: [] })
    })

    it('stops reading a call once it failed, or ended with its summary', () => {
        expect(isMeetingSettled(meeting({ state: 'failed' }))).toBe(true)
        expect(isMeetingSettled(meeting({ state: 'ended', elapsedMs: 60_000, recap: { summary: 'Done', actions: [] } }))).toBe(true)
        expect(isMeetingSettled(meeting({ state: 'live', recap: { summary: 'Early', actions: [] } }))).toBe(false)
    })

    it('waits a while for the summary, and not at all for a call left before it began', () => {
        const ended = meeting({ state: 'ended', elapsedMs: 60_000, events: [{ at: '2026-12-17T14:00:00.000Z', kind: 'left' }] })
        expect(isMeetingSettled(ended, Date.parse('2026-12-17T14:05:00.000Z'))).toBe(false)
        expect(isMeetingSettled(ended, Date.parse('2026-12-17T14:20:00.000Z'))).toBe(true)
        expect(isMeetingSettled(meeting({ state: 'ended', events: [{ at: '2026-12-17T14:00:00.000Z', kind: 'left' }] }), Date.parse('2026-12-17T14:00:10.000Z'))).toBe(true)
    })

    it('reads a call planned for later rarely, until the bot sets out', () => {
        const planned = { ...started, joinAt: '2026-12-18T09:00:00.000Z' }
        const now = Date.parse('2026-12-17T14:00:00.000Z')
        expect(isMeetingPlanned(planned, meeting({}), now)).toBe(true)
        expect(isMeetingPlanned(planned, meeting({ state: 'waiting', events: [{ at: '2026-12-18T09:00:10.000Z', kind: 'waiting' }] }), now)).toBe(false)
        expect(isMeetingPlanned(started, meeting({}), now)).toBe(false)
    })

    it('lights the last step of a call still going on', () => {
        expect(meetingStepTone('failed', false)).toBe('destructive')
        expect(meetingStepTone('waiting', true)).toBe('attention')
        expect(meetingStepTone('admitted', true)).toBe('live')
        expect(meetingStepTone('waiting', false)).toBe('muted')
    })

    it('reads why a call failed, a reason it does not know as unreachable', () => {
        expect(meetingFailureSchema.parse('busy')).toBe('busy')
        expect(meetingFailureSchema.parse('cancelled')).toBe('cancelled')
        expect(meetingFailureSchema.parse('kicked')).toBe('unavailable')
    })
})
