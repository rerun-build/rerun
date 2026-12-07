import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'
import { HUB_ROUTES, hubBaseUrl, hubRead } from '../runtime/hub-fetch.js'

const TIMEOUT_MS = 5000

export type EmbedOptions = { timeoutMs?: number }

export function embedBaseUrl(): string | null {
    return hubBaseUrl()
}

export async function embedText(text: string, { timeoutMs = TIMEOUT_MS }: EmbedOptions = {}): Promise<number[] | null> {
    try {
        const answer = await hubRead(HUB_ROUTES.embed, { method: 'POST', body: JSON.stringify({ text }) }, { timeoutMs }, async res => {
            if (!res.ok) {
                logger.warn({ status: res.status }, 'embed request failed')
                return null
            }
            const data = (await res.json()) as { embedding?: number[] | null }
            return Array.isArray(data.embedding) ? data.embedding : null
        })
        if (!answer) {
            logger.warn({ hubBaseUrl: embedBaseUrl(), hasKey: Boolean(env().RERUN_API_KEY) }, 'embedding skipped: hub base url or api key missing')
            return null
        }
        return answer.value
    } catch (err) {
        logger.debug({ err: String(err) }, 'embed request error')
        return null
    }
}
