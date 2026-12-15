import { describe, expect, it } from 'vitest'

import { isCalendarFile, readInvitation } from './ics'

// The shape Google Calendar sends: folded lines, escaped commas, a conference property, an alarm
// inside the event.
const GOOGLE_INVITE = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Paris',
    'BEGIN:STANDARD',
    'DTSTART:19701025T030000',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'DTSTART;TZID=Europe/Paris:20261216T140000',
    'DTEND;TZID=Europe/Paris:20261216T143000',
    'DTSTAMP:20261215T101500Z',
    'ORGANIZER;CN=Jane Doe:mailto:jane@acme.com',
    'UID:4abc123@google.com',
    'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=Jane Doe;X-NUM-GUESTS=0:mailto:jane@acme.com',
    'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;CN=nora.k7f2@rerun.email;X-NUM-GUESTS=0:mailto:nora.k7f2@rerun.email',
    'X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij',
    'DESCRIPTION:Weekly sync\\, pipeline review.\\nJoin with Google Meet: https://meet.goog',
    ' le.com/abc-defg-hij',
    'LOCATION:',
    'SUMMARY:Pipeline review',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:This is an event reminder',
    'TRIGGER:-P0DT0H10M0S',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n')

const OUTLOOK_INVITE = [
    'BEGIN:VCALENDAR',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    'ORGANIZER;CN="Doe, John":mailto:john@contoso.com',
    'ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=Nora:mailto:nora.k7f2@rerun.email',
    'SUMMARY;LANGUAGE=en-US:Kick-off',
    'DTSTART:20261217T090000Z',
    'DTEND:20261217T100000Z',
    'LOCATION;LANGUAGE=en-US:Microsoft Teams Meeting',
    'X-MICROSOFT-SKYPETEAMSMEETINGURL:https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n')

describe('readInvitation', () => {
    it('reads a Google Calendar invitation', () => {
        expect(readInvitation(GOOGLE_INVITE)).toEqual({
            method: 'REQUEST',
            uid: '4abc123@google.com',
            title: 'Pipeline review',
            start: '2026-12-16T14:00:00',
            end: '2026-12-16T14:30:00',
            timeZone: 'Europe/Paris',
            allDay: false,
            organizer: { name: 'Jane Doe', email: 'jane@acme.com', status: null },
            attendees: [
                { name: 'Jane Doe', email: 'jane@acme.com', status: 'accepted' },
                { name: 'nora.k7f2@rerun.email', email: 'nora.k7f2@rerun.email', status: 'needs-action' },
            ],
            location: null,
            videoLink: 'https://meet.google.com/abc-defg-hij',
            description: 'Weekly sync, pipeline review.\nJoin with Google Meet: https://meet.google.com/abc-defg-hij',
        })
    })

    it('reads an Outlook invitation, in UTC, with a quoted name and a Teams link', () => {
        const invitation = readInvitation(OUTLOOK_INVITE)
        expect(invitation).toMatchObject({ title: 'Kick-off', start: '2026-12-17T09:00:00Z', timeZone: 'UTC', organizer: { name: 'Doe, John', email: 'john@contoso.com' }, location: 'Microsoft Teams Meeting' })
        expect(invitation?.videoLink).toBe('https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0')
    })

    it('reads an all-day event', () => {
        expect(readInvitation('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20261224\nSUMMARY:Off\nEND:VEVENT\nEND:VCALENDAR')).toMatchObject({ start: '2026-12-24', allDay: true, timeZone: null })
    })

    it('ignores a link that is not a video call, and a file with no event', () => {
        expect(readInvitation('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDESCRIPTION:See https://evil.example/meet.google.com\nEND:VEVENT\nEND:VCALENDAR')?.videoLink).toBeNull()
        expect(readInvitation('BEGIN:VCALENDAR\nEND:VCALENDAR')).toBeNull()
    })
})

describe('isCalendarFile', () => {
    it('knows a calendar by its type or its name', () => {
        expect(isCalendarFile('invite.ics', 'application/octet-stream')).toBe(true)
        expect(isCalendarFile('invite', 'text/calendar; method=REQUEST')).toBe(true)
        expect(isCalendarFile('notes.txt', 'text/plain')).toBe(false)
    })
})
