import { vi } from 'vitest'
import { setEnv } from '../../config/env.js'
import { NOBODY } from '../person-access.js'

// A hub that answers what a person may do now, for the tests of what the engine keeps going in their name.
// Every other request goes through.

export type PersonAnswer = { computer: boolean; run: { callableAgentIds?: string[]; permissions: string[]; brainReader: { id: string; all: boolean; boxes: 'all' | string[] } } | null }

export const NO_ACCESS: PersonAnswer = { computer: false, run: null }

export function personHub() {
    const hub = {
        answer: NO_ACCESS as PersonAnswer | 'silent' | 'predates',
        asked: [] as { personId: string; agentId: string }[],
        off: () => {
            vi.unstubAllGlobals()
            setEnv({ RERUN_HUB_BASE_URL: '' })
        },
    }
    const passThrough = globalThis.fetch
    setEnv({ RERUN_HUB_BASE_URL: 'http://person-hub.test', RERUN_API_KEY: process.env.RERUN_API_KEY || 'box-key' })
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input)
        if (!url.startsWith('http://person-hub.test')) return passThrough(input, init)
        if (!url.endsWith('/api/engines/person')) return new Response('', { status: 404 })
        hub.asked.push(JSON.parse(String(init?.body)))
        if (hub.answer === 'silent') throw new TypeError('fetch failed')
        if (hub.answer === 'predates') return new Response('', { status: 404 })
        return Response.json(hub.asked.at(-1)!.personId === NOBODY ? NO_ACCESS : hub.answer)
    })
    return hub
}
