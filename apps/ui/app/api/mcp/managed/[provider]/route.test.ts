import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargeManagedCall, checkManagedCredit, managedPriceMultiplier } from '@rerun/cloud/billing.server'
import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { getManagedProvider } from '@/lib/managed/registry'
import type { ManagedProvider } from '@/lib/managed/types'
import { POST } from './route'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn() }))
vi.mock('@/lib/brand/workspace', async () => ({ workspaceBrand: async () => (await import('@rerun/contracts')).RERUN_BRAND }))
vi.mock('@/lib/managed/registry', () => ({ getManagedProvider: vi.fn() }))
vi.mock('@rerun/cloud/billing.server', () => ({ checkManagedCredit: vi.fn(), chargeManagedCall: vi.fn(), managedPriceMultiplier: vi.fn() }))

const BOX_KEY = 'box-key-of-workspace-7'

const listForms = vi.fn()

const provider: ManagedProvider = {
    id: 'typeform',
    label: 'Typeform',
    oauth: { authorizationEndpoint: 'https://auth.test', tokenEndpoint: 'https://token.test', scopes: [], clientIdEnv: 'X', clientSecretEnv: 'Y' },
    tools: [{ name: 'list_forms', description: 'List forms', inputSchema: { type: 'object' }, execute: listForms }],
}

function request(body: unknown, headers: Record<string, string> = {}) {
    return new Request('https://rerun.test/api/mcp/managed/typeform', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-rerun-key': BOX_KEY, authorization: 'Bearer third-party-token', ...headers },
        body: JSON.stringify(body),
    })
}

function context(providerId = 'typeform') {
    return { params: Promise.resolve({ provider: providerId }) }
}

function toolCall(name: string) {
    return { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { page: 2 } } }
}

describe('POST /api/mcp/managed/[provider]', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(getManagedProvider).mockImplementation(id => (id === provider.id ? provider : undefined))
        vi.mocked(authenticateEngineToken).mockImplementation(async token => (token === BOX_KEY ? { workspaceId: 7 } : null))
        listForms.mockResolvedValue({ items: [] })
        vi.mocked(managedPriceMultiplier).mockReturnValue(null)
        vi.mocked(checkManagedCredit).mockResolvedValue('ok')
        vi.mocked(chargeManagedCall).mockResolvedValue(0)
    })

    it('answers 404 for a provider Rerun does not manage', async () => {
        const response = await POST(request(toolCall('list_forms')), context('gmail'))

        expect(response.status).toBe(404)
        expect(listForms).not.toHaveBeenCalled()
    })

    it('answers 401 without an engine key', async () => {
        const response = await POST(request(toolCall('list_forms'), { 'x-rerun-key': '' }), context())

        expect(response.status).toBe(401)
        expect(listForms).not.toHaveBeenCalled()
    })

    it('answers 401 with an engine key that names no machine', async () => {
        const response = await POST(request(toolCall('list_forms'), { 'x-rerun-key': 'forged-key' }), context())

        expect(response.status).toBe(401)
        expect(authenticateEngineToken).toHaveBeenCalledWith('forged-key')
        expect(listForms).not.toHaveBeenCalled()
    })

    it('refuses a tool the provider does not define with -32601', async () => {
        const response = await POST(request(toolCall('delete_account')), context())

        expect(await response.json()).toEqual({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'Unknown tool: delete_account' } })
        expect(listForms).not.toHaveBeenCalled()
    })

    it('answers a tool call without a third-party token with a not connected tool error', async () => {
        const response = await POST(request(toolCall('list_forms'), { authorization: '' }), context())

        expect(await response.json()).toMatchObject({ result: { isError: true } })
        expect(listForms).not.toHaveBeenCalled()
    })

    it('runs the tool with the forwarded third-party token', async () => {
        const response = await POST(request(toolCall('list_forms')), context())

        expect(await response.json()).toMatchObject({ result: { structuredContent: { items: [] } } })
        expect(listForms).toHaveBeenCalledWith({ page: 2 }, 'third-party-token')
    })

    it('lists the tool definitions without their implementation', async () => {
        const response = await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), context())

        expect(await response.json()).toEqual({ jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'list_forms', description: 'List forms', inputSchema: { type: 'object' } }] } })
    })

    it('answers a parse error on a body that is not JSON', async () => {
        const response = await POST(new Request('https://rerun.test/api/mcp/managed/typeform', { method: 'POST', headers: { 'x-rerun-key': BOX_KEY }, body: '{oops' }), context())

        expect(await response.json()).toMatchObject({ error: { code: -32700 } })
    })

    describe('a provider Rerun pays per call', () => {
        const post = vi.fn()
        const paid: ManagedProvider = {
            ...provider,
            id: 'x',
            tools: [{ name: 'create_post', description: 'Post.', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false }, execute: post }],
            pricing: {
                estimate: () => ({ operation: 'post', costMicros: 200_000 }),
                actual: (_tool, args) => ({ operation: 'post', costMicros: args.text === 'link' ? 200_000 : 15_000 }),
                priceNote: (_tool, billed) => `Costs ${billed(15_000)}.`,
                headline: { operation: 'post', costMicros: 15_000 },
            },
        }

        function paidCall(text: string) {
            return request({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_post', arguments: { text } } }, { 'x-rerun-agent': 'agent-1' })
        }

        beforeEach(() => {
            vi.mocked(getManagedProvider).mockImplementation(id => (id === paid.id ? paid : undefined))
            post.mockResolvedValue({ data: { id: '1' } })
        })

        it('refuses a call the credit does not cover, without calling the third party', async () => {
            vi.mocked(checkManagedCredit).mockResolvedValue('exhausted')

            const body = await (await POST(paidCall('hello'), context('x'))).json()

            expect(checkManagedCredit).toHaveBeenCalledWith(7, 200_000)
            expect(body.result.isError).toBe(true)
            expect(body.result.content[0].text).toContain('credit')
            expect(post).not.toHaveBeenCalled()
            expect(chargeManagedCall).not.toHaveBeenCalled()
        })

        it('says the credit is paused rather than used up', async () => {
            vi.mocked(checkManagedCredit).mockResolvedValue('paused')

            const body = await (await POST(paidCall('hello'), context('x'))).json()

            expect(body.result.content[0].text).toContain('paused')
            expect(post).not.toHaveBeenCalled()
        })

        it('bills what the call really cost once it answered', async () => {
            const body = await (await POST(paidCall('hello'), context('x'))).json()

            expect(body.result.structuredContent).toEqual({ data: { id: '1' } })
            expect(chargeManagedCall).toHaveBeenCalledWith({ workspaceId: 7, engineAgentId: 'agent-1', provider: 'x', operation: 'post', costMicros: 15_000 })
        })

        it('bills nothing when the third party failed', async () => {
            post.mockRejectedValue(new Error('X API 403: forbidden'))

            const body = await (await POST(paidCall('hello'), context('x'))).json()

            expect(body.result.isError).toBe(true)
            expect(chargeManagedCall).not.toHaveBeenCalled()
        })

        it('still answers a call whose debit did not land', async () => {
            vi.mocked(chargeManagedCall).mockRejectedValue(new Error('rpc down'))

            const body = await (await POST(paidCall('hello'), context('x'))).json()

            expect(body.result.structuredContent).toEqual({ data: { id: '1' } })
        })

        it('tells the coworker the price in each description, and the engine which tool writes', async () => {
            vi.mocked(managedPriceMultiplier).mockReturnValue(1.25)

            const body = await (await POST(request({ jsonrpc: '2.0', id: 4, method: 'tools/list' }), context('x'))).json()

            expect(body.result.tools).toEqual([{ name: 'create_post', description: 'Post. Costs 1.9 credits.', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } }])
        })

        it('prices nothing on a self-hosted install', async () => {
            const body = await (await POST(request({ jsonrpc: '2.0', id: 4, method: 'tools/list' }), context('x'))).json()

            expect(body.result.tools[0].description).toBe('Post.')
        })
    })
})
