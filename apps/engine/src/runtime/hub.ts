import { logger } from '../lib/logger.js'
import { productText } from '../brand/brand.js'
import { HUB_ROUTES, hubRead, type HubCaller } from './hub-fetch.js'

const TIMEOUT_MS = 20_000

// `send_message` waits on the agent it wrote to, the first Box of a workspace claims a machine, and a
// published video of up to 200 MB is copied to storage before the hub answers: these calls routinely
// outlast the 20 s the service-catalog calls get.
export const ACCOUNT_HUB_TIMEOUT_MS = 180_000

let serialTail: Promise<unknown> = Promise.resolve()

// One queue for the whole engine: two coworkers created at once, by the foreman or by a coworker,
// would otherwise race for the same handle and the same cell.
export function runHubSerially<T>(task: () => Promise<T>): Promise<T> {
    const next = serialTail.then(task, task)
    serialTail = next.catch(() => {})
    return next
}

export async function callHub(caller: HubCaller, tool: string, args: Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<unknown> {
    const answer = await hubRead(HUB_ROUTES.hub, { method: 'POST', body: JSON.stringify({ tool, args }) }, { caller, timeoutMs }, async res => {
        if (!res.ok) {
            const body = await res.text().catch(() => '')
            logger.warn({ agent: caller.id, tool, status: res.status }, 'hub call failed')
            throw new Error(`Hub call failed (${res.status})${body ? `: ${body}` : ''}`)
        }
        return (await res.json()) as unknown
    })
    if (!answer) throw new Error(productText('Service catalog is unavailable: the engine is not linked to a Rerun hub.'))
    return answer.value
}
