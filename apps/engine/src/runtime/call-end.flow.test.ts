import { mkdtempSync } from 'node:fs'
import { createServer as createHttpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-call-end-flow-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_DESKTOP = 'off'

const { afterAll, beforeAll, describe, expect, it, vi } = await import('vitest')
const { createServer } = await import('../http/server.js')
const { migrate } = await import('../db/migrate.js')
const { sessionClaimCount } = await import('./run-control.js')
const { parseCallEnd, visibleText } = await import('@rerun/contracts')
const { startScriptedModel } = await import('../remote/__fixtures__/scripted-model.mjs')

// RER-1303: a coworker sends another one a task without waiting, the other one dies on its provider,
// and the first one used to never hear of it. It is now woken in the conversation it sent the task
// from, and cannot send it to the same coworker again from that run.

const app = createServer()
let model: Awaited<ReturnType<typeof startScriptedModel>>
let broken: Server
let caller = ''
let callee = ''
let toolsWhenWoken: string[] = []
let calledAgainWhenWoken = ''

const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

async function messagesOf(agentId: string, sessionId: string): Promise<{ role: string; text: string }[]> {
    const res = await send('GET', `/agents/${agentId}/sessions/${sessionId}/messages`)
    const { messages } = (await res.json()) as { messages: { role: string; contentJson: string }[] }
    return messages.map(message => {
        return { role: message.role, text: visibleText(JSON.parse(message.contentJson), '\n') }
    })
}

beforeAll(async () => {
    await migrate()
    model = await startScriptedModel(({ tools, last, lastText }) => {
        if (last?.role === 'user' && lastText.includes('<call_end')) {
            toolsWhenWoken = tools
            return { toolCalls: [{ name: 'call_agent', arguments: { agent: 'enrich', message: 'Try again', wait: false } }] }
        }
        if (last?.role === 'tool' && lastText.includes('just failed on what you sent it')) {
            calledAgainWhenWoken = lastText
            return { text: 'Enrich is out of credits: top up its provider and I will send it again.' }
        }
        if (last?.role === 'tool' && lastText.includes('dispatched')) return { text: 'Sent to Enrich.' }
        return { toolCalls: [{ name: 'call_agent', arguments: { agent: 'enrich', message: 'Close the Fuse signal monitor now.', wait: false } }] }
    })
    broken = createHttpServer((req, res) => {
        req.resume()
        req.on('end', () => {
            if (req.method === 'GET' && req.url?.endsWith('/models')) {
                res.writeHead(200, { 'content-type': 'application/json' })
                return res.end(JSON.stringify({ object: 'list', data: [{ id: 'scripted', object: 'model' }] }))
            }
            res.writeHead(400, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ error: { message: 'This request requires more credits', type: 'invalid_request_error' } }))
        })
    })
    await new Promise<void>(done => broken.listen(0, '127.0.0.1', done))
    const working = (await (await send('POST', '/connections', { name: 'Scripted', provider: 'custom', baseUrl: model.url, models: ['scripted'] })).json()) as { id: string }
    const outOfCredits = (await (await send('POST', '/connections', { name: 'Broken', provider: 'custom', baseUrl: `http://127.0.0.1:${(broken.address() as AddressInfo).port}/v1`, models: ['scripted'] })).json()) as { id: string }
    caller = ((await (await send('POST', '/agents', { config: { name: 'sales', connectionId: working.id, provider: 'custom', model: 'scripted' } })).json()) as { id: string }).id
    callee = ((await (await send('POST', '/agents', { config: { name: 'enrich', connectionId: outOfCredits.id, provider: 'custom', model: 'scripted' } })).json()) as { id: string }).id
}, 30_000)

afterAll(async () => {
    await model.close()
    await new Promise(done => broken.close(done))
})

describe('a task sent to another coworker that fails', () => {
    it('wakes the coworker that sent it, in the conversation it sent it from, and it cannot send it there again', async () => {
        const res = await send('POST', `/agents/${caller}/chat`, { message: 'Get the Fuse monitor closed', author: { id: 'u1', name: 'Clement' } })
        await res.text()
        const sessionId = res.headers.get('x-session-id')!

        await vi.waitFor(async () => expect((await messagesOf(caller, sessionId)).at(-1)?.text).toContain('top up its provider'), { timeout: 20_000 })
        await vi.waitFor(() => expect(sessionClaimCount()).toBe(0), { timeout: 10_000 })

        const wakes = (await messagesOf(caller, sessionId)).filter(message => message.role === 'user' && parseCallEnd(message.text))
        expect(wakes).toHaveLength(1)
        const end = parseCallEnd(wakes[0].text)
        expect(end).toMatchObject({ coworker: 'enrich', state: 'failed' })
        expect(end?.report).toContain('requires more credits')
        expect(end?.report).toContain('Close the Fuse signal monitor now.')
        expect(toolsWhenWoken).toContain('call_agent')
        expect(calledAgainWhenWoken).toContain('Coworker "enrich" just failed on what you sent it')

        const runs = (await (await send('GET', `/agents/${caller}/runs?session=${sessionId}`)).json()) as { runs: { triggerSource: string | null }[] }
        expect(runs.runs.map(run => run.triggerSource)).toContain('call_end')
        const calls = (await (await send('GET', `/agents/${callee}/sessions`)).json()) as { sessions: { originSessionId: string | null }[] }
        expect(calls.sessions.filter(session => session.originSessionId === sessionId)).toHaveLength(1)
    }, 40_000)
})
