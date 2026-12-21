import { mobileApi, type Meeting } from '@rerun/contracts'

import { actorFromContext, COWORKER_NOT_FOUND } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { leaveMeetingOf, readMeeting, retryMeetingOf, type MeetingRead } from '@/app/api/_services/meetings.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'

export const dynamic = 'force-dynamic'

// A meeting the engine no longer knows reads as one the caller does not reach.
function meetingOf(read: MeetingRead): Meeting {
    if ('gone' in read) throw new AuthorizationError(COWORKER_NOT_FOUND)
    return read.meeting
}

export const GET = apiRoute(mobileApi.getMeeting, { auth: 'member' }, async ({ ctx, params }) => meetingOf(await readMeeting(params.id, params.meetingId, actorFromContext(ctx))))

export const POST = apiRoute(mobileApi.actOnMeeting, { auth: 'member' }, async ({ ctx, params, body }) => {
    const act = body.action === 'leave' ? leaveMeetingOf : retryMeetingOf
    return meetingOf(await act(params.id, params.meetingId, actorFromContext(ctx)))
})
