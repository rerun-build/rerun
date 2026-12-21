import { mobileApi, type Meeting, type MeetingAction } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchMeeting(caller: Caller, agentId: string, meetingId: string): Promise<Meeting> {
    return hub(mobileApi.getMeeting, { ...caller, params: { id: agentId, meetingId } })
}

export async function actOnMeeting(caller: Caller, agentId: string, meetingId: string, action: MeetingAction['action']): Promise<Meeting> {
    return hub(mobileApi.actOnMeeting, { ...caller, params: { id: agentId, meetingId }, body: { action } })
}
