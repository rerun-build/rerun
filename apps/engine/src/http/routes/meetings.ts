import { Hono } from 'hono'
import { agentExists } from '../../agents/loader.js'
import { getAgent } from '../../agents/registry.js'
import { getMeeting, meetingView } from '../../db/repos/meetings.js'
import { HttpError, notFound } from '../../lib/errors.js'
import { leaveMeeting, retryMeeting, type MeetingOutcome } from '../../meetings/service.js'

// A coworker's video calls: the hub reads one for its chat card, and relays Leave and Try again from it.
export const meetingRoutes = new Hono()

function agentIdOf(id: string | undefined): string {
    if (!id || !agentExists(id)) throw notFound('agent')
    return id
}

function answered<T>(outcome: MeetingOutcome<T>): T {
    if (outcome.ok) return outcome.value
    if ('needsMachine' in outcome) throw new HttpError(409, 'needsMachine')
    if (outcome.refusal === 'notFound') throw notFound('meeting')
    throw new HttpError(outcome.refusal === 'unavailable' ? 503 : 409, outcome.refusal)
}

meetingRoutes.get('/:meetingId', async c => {
    const row = await getMeeting(agentIdOf(c.req.param('id')), c.req.param('meetingId'))
    if (!row) throw notFound('meeting')
    return c.json(meetingView(row))
})

meetingRoutes.post('/:meetingId/leave', async c => {
    const agent = await getAgent(agentIdOf(c.req.param('id')))
    return c.json(answered(await leaveMeeting(agent, c.req.param('meetingId'))))
})

meetingRoutes.post('/:meetingId/retry', async c => {
    const agent = await getAgent(agentIdOf(c.req.param('id')))
    return c.json(answered(await retryMeeting(agent, c.req.param('meetingId'))))
})
