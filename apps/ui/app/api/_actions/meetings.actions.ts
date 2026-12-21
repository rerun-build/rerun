'use server'

import type { Meeting } from '@rerun/contracts'

import { leaveMeetingOf, readMeeting, retryMeetingOf } from '@/app/api/_services/meetings.service'
import { failureOf, type ActionFailure } from '@/lib/i18n/action-error'

type MeetingResult = ({ ok: true } & ({ meeting: Meeting } | { gone: true })) | ActionFailure

export async function meetingAction(agentId: string, meetingId: string): Promise<MeetingResult> {
    try {
        return { ok: true, ...(await readMeeting(agentId, meetingId)) }
    } catch (err) {
        return failureOf(err)
    }
}

export async function leaveMeetingAction(agentId: string, meetingId: string): Promise<MeetingResult> {
    try {
        return { ok: true, ...(await leaveMeetingOf(agentId, meetingId)) }
    } catch (err) {
        return failureOf(err)
    }
}

export async function retryMeetingAction(agentId: string, meetingId: string): Promise<MeetingResult> {
    try {
        return { ok: true, ...(await retryMeetingOf(agentId, meetingId)) }
    } catch (err) {
        return failureOf(err)
    }
}
