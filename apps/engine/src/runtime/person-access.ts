import { enginePersonSchema, type EnginePerson } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { personOf, type RunTrigger } from './context.js'
import { HUB_ROUTES, hubRead } from './hub-fetch.js'

// What someone may do with a coworker is the hub's to say, and it changes while the engine works for
// them: the engine asks again whenever it carries on in their name.

const ASK_TIMEOUT_MS = 10_000

// Asked about when no one is named: a hub that answers says they have no access.
export const NOBODY = 'nobody'

// `unanswered`: the hub did not say, which is worth asking again. `unasked`: there is no hub to ask, or
// one that predates the question.
export type PersonAccess = { state: 'answered'; access: EnginePerson } | { state: 'unanswered' } | { state: 'unasked' }

export async function askPersonAccess(agentId: string, personId: string): Promise<PersonAccess> {
    try {
        const asked = await hubRead(HUB_ROUTES.enginePerson, { method: 'POST', body: JSON.stringify({ personId, agentId }) }, { timeoutMs: ASK_TIMEOUT_MS }, async (res): Promise<PersonAccess> => {
            if (res.status === 404) return { state: 'unasked' }
            if (!res.ok) throw new Error(`the hub answered ${res.status}`)
            return { state: 'answered', access: enginePersonSchema.parse(await res.json()) }
        })
        return asked?.value ?? { state: 'unasked' }
    } catch (err) {
        logger.warn({ err, agentId }, 'the hub did not say what a person may do')
        return { state: 'unanswered' }
    }
}

// How long a wake the hub left unanswered waits before it asks again.
export const HUB_RETRY_MS = 15_000

export type WakeRights = { state: 'ready'; trigger: RunTrigger } | { state: 'refused' } | { state: 'unanswered' }

// The trigger of a run that starts by itself, with what the person it works for may do now. A run nobody
// is behind is ready as it is. `refused`: that person may not have the coworker work any more. `personId`
// names them where the trigger does not carry them yet.
export async function wakeRights(agentId: string, trigger: RunTrigger, personId = personOf(trigger)?.brainReader?.id): Promise<WakeRights> {
    const personTrigger = personOf(trigger)
    if (!personTrigger || !personId) return { state: 'ready', trigger }
    const asked = await askPersonAccess(agentId, personId)
    if (asked.state === 'unanswered') return asked
    if (asked.state === 'unasked') return { state: 'ready', trigger }
    const { run } = asked.access
    if (!run) {
        logger.info({ agentId, source: trigger.source }, 'run not started: the person it works for may not have this coworker work')
        return { state: 'refused' }
    }
    return { state: 'ready', trigger: { ...personTrigger, callableAgentIds: run.callableAgentIds, permissions: run.permissions, brainReader: run.brainReader } }
}
