import { createHash } from 'node:crypto'
import { SCREEN_MAX_CHARS, SCREEN_MAX_KEYS, screenCut, screenResponseSchema, type ScreenRequest, type ScreenResponse } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { HUB_ROUTES, hubLinked, hubRead, type HubCaller } from '../runtime/hub-fetch.js'

// How long a text waits on the hub's screening before it goes through as it is: a piece takes ~210 ms
// and the pieces are asked together, so this only bites when the hub or the model is in trouble.
const SCREEN_TIMEOUT_MS = 2000

const UNAVAILABLE: ScreenResponse = { verdict: 'unavailable', confidence: null, withheld: [] }

const CLEAN: ScreenResponse = { verdict: 'clean', confidence: null, withheld: [] }

// The passages already read as clean, by their keys, the last used at the end: a routine that reads the
// same list again has only what is new in it screened. About 2 MB when full, gone with the process.
const CACHE_SIZE = 20_000
const cleanPassages = new Set<string>()

function remember(keys: string[]): void {
    for (const key of keys) {
        cleanPassages.delete(key)
        cleanPassages.add(key)
    }
    for (const oldest of cleanPassages) {
        if (cleanPassages.size <= CACHE_SIZE) break
        cleanPassages.delete(oldest)
    }
}

export function resetScreenCache(): void {
    cleanPassages.clear()
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')

// What the hub's screening (POST /api/screen) made of a text. Never throws: no hub, a hub that predates
// the route, a timeout or an answer of another shape all come back `unavailable`, which changes nothing.
export async function screenWithHub(caller: HubCaller, request: Omit<ScreenRequest, 'known'>, signal?: AbortSignal): Promise<ScreenResponse> {
    if (!hubLinked() || !request.content.trim() || request.content.length > SCREEN_MAX_CHARS) return UNAVAILABLE
    const { keys } = screenCut(request.kind, request.content, sha256)
    const known = keys.filter(key => cleanPassages.has(key))
    remember(known)
    if (known.length === keys.length) return CLEAN
    const body = JSON.stringify({ ...request, known: known.slice(0, SCREEN_MAX_KEYS) } satisfies ScreenRequest)
    try {
        const answer = await hubRead(HUB_ROUTES.screen, { method: 'POST', body }, { caller, timeoutMs: SCREEN_TIMEOUT_MS, signal }, async res =>
            res.ok ? screenResponseSchema.safeParse(await res.json()) : null,
        )
        const parsed = answer?.value
        if (!parsed?.success) return UNAVAILABLE
        remember(parsed.data.clean ?? [])
        return parsed.data
    } catch (err) {
        if (signal?.aborted) throw err
        logger.debug({ agent: caller.id, err }, 'screening unavailable')
        return UNAVAILABLE
    }
}
