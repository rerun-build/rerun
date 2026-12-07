import { logger } from '../lib/logger.js'
import { productText } from '../brand/brand.js'
import { HUB_ROUTES, hubRead, type HubCaller } from './hub-fetch.js'

const TIMEOUT_MS = 20_000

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
