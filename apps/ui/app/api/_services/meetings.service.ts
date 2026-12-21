import type { Meeting } from '@rerun/contracts'

import { agentRowIdOfAnyId, requireLightSessionActor, type Actor } from '@/app/api/_auth/access'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { EngineRequestError, getMeeting, leaveMeeting, retryMeeting } from '@/lib/engine/client'

// A video call a coworker sits in, as its chat card reads it and acts on it, on the web and on the
// phone. Anyone who uses the coworker reaches its calls.

export type MeetingRead = { meeting: Meeting } | { gone: true }

// The card names the coworker by its engine id, as the tool that sent it into the call does.
async function engineOf(agentId: string, actor?: Actor) {
    const resolved = actor ?? (await requireLightSessionActor())
    return resolveAgentTarget(await agentRowIdOfAnyId(agentId, resolved.workspaceId), 'use', resolved)
}

// `gone`: the meeting cannot be read any more (the coworker was deleted, or the engine was replaced).
const goneOn404 = async (read: () => Promise<Meeting>): Promise<MeetingRead> => {
    try {
        return { meeting: await read() }
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) return { gone: true }
        throw err
    }
}

export async function readMeeting(agentId: string, meetingId: string, actor?: Actor): Promise<MeetingRead> {
    const { conn, engineAgentId } = await engineOf(agentId, actor)
    return goneOn404(() => getMeeting(conn, engineAgentId, meetingId))
}

export async function leaveMeetingOf(agentId: string, meetingId: string, actor?: Actor): Promise<MeetingRead> {
    const { conn, engineAgentId } = await engineOf(agentId, actor)
    return goneOn404(() => leaveMeeting(conn, engineAgentId, meetingId))
}

export async function retryMeetingOf(agentId: string, meetingId: string, actor?: Actor): Promise<MeetingRead> {
    const { conn, engineAgentId } = await engineOf(agentId, actor)
    return goneOn404(() => retryMeeting(conn, engineAgentId, meetingId))
}
