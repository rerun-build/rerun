'use server'

import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { EngineRequestError, getSchedule, getTrigger } from '@/lib/engine/client'
import type { EngineConnection, EngineSchedule, EngineTrigger } from '@/lib/engine/types'
import { requireFeatureContext } from '@/lib/workspace/features.server'
import { isRecord, type WorkspaceFeature } from '@rerun/contracts'

export type RunOriginRead<T> = { status: 'found'; item: T } | { status: 'deleted' } | { status: 'unavailable' }

// What started a run, as the engine has it now. Only the engine's own "not found" is a deletion: a
// machine that does not answer, or an engine without the route, must never read as one.
async function readRunOrigin<T>(agentId: string, feature: WorkspaceFeature, notFound: string, read: (conn: EngineConnection, engineAgentId: string) => Promise<T>): Promise<RunOriginRead<T>> {
    try {
        await requireFeatureContext(feature)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return { status: 'found', item: await read(conn, engineAgentId) }
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404 && isRecord(err.body) && err.body.error === notFound) return { status: 'deleted' }
        return { status: 'unavailable' }
    }
}

export async function readTriggerAction(agentId: string, slug: string): Promise<RunOriginRead<EngineTrigger>> {
    return readRunOrigin(agentId, 'triggers', 'trigger not found', (conn, engineAgentId) => getTrigger(conn, engineAgentId, slug))
}

export async function readScheduleAction(agentId: string, slug: string): Promise<RunOriginRead<EngineSchedule>> {
    return readRunOrigin(agentId, 'routines', 'schedule not found', (conn, engineAgentId) => getSchedule(conn, engineAgentId, slug))
}
