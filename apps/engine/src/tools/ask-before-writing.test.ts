import { beforeEach, describe, expect, it, vi } from 'vitest'
import { serializeApprovalDecisions } from '@rerun/contracts'
import type { RunContext } from '../runtime/context.js'
import type { PooledMcp } from './mcp-pool.js'
import type { RunMcpServer } from './mcp-relay.js'

const stored = vi.hoisted(() => ({ rows: [] as { role: string; contentJson: string }[] }))

vi.mock('../db/repos/messages.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../db/repos/messages.js')>()),
    listMessages: async () => stored.rows,
}))

const { approvalDetail, approvedCalls, askingMcp, askingRunServers, askingServers } = await import('./ask-before-writing.js')

type Item = { action: string; detail?: string }

const approvalCard = (items: Item[], { toolName = 'request_approval', asText = false } = {}) => ({
    role: 'assistant',
    contentJson: JSON.stringify([{ type: 'text', text: 'Here is the post.' }, { type: 'tool-call', toolCallId: 'a1', toolName, input: { approvals: asText ? JSON.stringify(items) : items } }]),
})

const decisions = (items: Item[], verdicts: ('approved' | 'declined')[]) => ({
    role: 'user',
    contentJson: JSON.stringify(serializeApprovalDecisions(items.map((item, i) => ({ action: item.action, detail: item.detail, decision: verdicts[i]! })))),
})

const freeText = (text: string) => ({ role: 'user', contentJson: JSON.stringify([{ type: 'text', text }]) })

const POST_ARGS = { text: 'Our new release is live:  Rerun 2.0' }
const POST: Item = { action: 'Publier sur X', detail: approvalDetail('x_create_post', POST_ARGS) }

let session = 0

function ctx(requestApproval = true) {
    session += 1
    return { agent: { id: 'writer', config: { tools: { requestApproval } } }, sessionId: `s${session}` } as unknown as RunContext
}

function server(answer: { isError?: boolean } = {}): PooledMcp & { call: PooledMcp['call'] & ReturnType<typeof vi.fn> } {
    return {
        agentId: 'writer',
        name: 'x',
        tools: [
            { name: 'x_create_post', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
            { name: 'x_send_dm', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
            { name: 'x_list_mentions', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
        ] as PooledMcp['tools'],
        call: vi.fn(async () => ({ content: [{ type: 'text' as const, text: '{"data":{"id":"1"}}' }], ...answer })) as PooledMcp['call'] & ReturnType<typeof vi.fn>,
    }
}

const heldText = (result: unknown) => JSON.parse((result as { content: { text: string }[] }).content[0]!.text)

beforeEach(() => {
    stored.rows = []
})

describe('approvalDetail', () => {
    it('names the tool, then every argument by its name, whatever order the call gives them', () => {
        expect(approvalDetail('x_create_post', { text: 'Thanks!', replyToPostId: '1888', imageUrls: ['https://f.test/a.png', 'https://f.test/b.png'] })).toBe(
            'x_create_post · imageUrls: https://f.test/a.png, https://f.test/b.png · replyToPostId: 1888 · text: Thanks!',
        )
        expect(approvalDetail('x_create_post', { replyToPostId: '1888', text: 'Thanks!' })).toBe(approvalDetail('x_create_post', { text: 'Thanks!', replyToPostId: '1888' }))
    })
})

describe('approvedCalls', () => {
    it('grants nothing without a card, or while it waits', () => {
        expect(approvedCalls([])).toBeNull()
        expect(approvedCalls([approvalCard([POST])])).toBeNull()
    })

    it('grants the detail of what was approved, with its spacing evened out', () => {
        expect(approvedCalls([approvalCard([POST]), decisions([POST], ['approved'])])).toEqual({ card: 'a1', details: new Set(['x_create_post · text: Our new release is live: Rerun 2.0']) })
    })

    it('grants nothing that was declined, item by item', () => {
        const other = { action: 'Send a DM to @ana', detail: approvalDetail('x_send_dm', { recipientId: '42', text: 'Thanks!' }) }
        expect([...approvedCalls([approvalCard([POST, other]), decisions([POST, other], ['declined', 'approved'])])!.details]).toEqual([other.detail])
    })

    it('closes with the next free message of the person', () => {
        expect(approvedCalls([approvalCard([POST]), decisions([POST], ['approved']), freeText('now post another one')])).toBeNull()
    })

    it('reads a card a CLI made through its bridge, and one whose approvals came as JSON text', () => {
        expect(approvedCalls([approvalCard([POST], { toolName: 'mcp__rerun__request_approval' }), decisions([POST], ['approved'])])?.details.size).toBe(1)
        expect(approvedCalls([approvalCard([POST], { asText: true }), decisions([POST], ['approved'])])?.details.size).toBe(1)
    })
})

describe('askingMcp', () => {
    it('lets a tool that reads through without a card', async () => {
        const pooled = server()
        await askingMcp(pooled, ctx()).call('x_list_mentions', {})
        expect(pooled.call).toHaveBeenCalledOnce()
    })

    it('holds a tool that writes until it is approved, and gives the detail to ask with', async () => {
        const pooled = server()
        const result = await askingMcp(pooled, ctx()).call('x_create_post', { text: 'hello' })
        expect(pooled.call).not.toHaveBeenCalled()
        expect(heldText(result)).toMatchObject({ status: 'needs_approval', detail: 'x_create_post · text: hello' })
        expect(heldText(result).instruction).toContain('request_approval')
    })

    it('runs it once the person approved that very call', async () => {
        stored.rows = [approvalCard([POST]), decisions([POST], ['approved'])]
        const pooled = server()
        await askingMcp(pooled, ctx()).call('x_create_post', { text: 'Our new release is live: Rerun 2.0' })
        expect(pooled.call).toHaveBeenCalledOnce()
    })

    it('refuses another tool with the same text, part of the text, and another reply', async () => {
        const dm = { action: 'Send a DM', detail: approvalDetail('x_send_dm', { recipientId: '42', text: 'Thanks!' }) }
        const reply = { action: 'Reply', detail: approvalDetail('x_create_post', { text: 'Thanks!', replyToPostId: '1888' }) }
        stored.rows = [approvalCard([dm, reply]), decisions([dm, reply], ['approved', 'approved'])]
        const pooled = server()
        const asking = askingMcp(pooled, ctx())
        await asking.call('x_create_post', { text: 'Thanks!' })
        await asking.call('x_create_post', { text: 'Thanks', replyToPostId: '1888' })
        await asking.call('x_create_post', { text: 'Thanks!', replyToPostId: '1999' })
        expect(pooled.call).not.toHaveBeenCalled()
    })

    it('runs an approved call once, and again after a failure', async () => {
        stored.rows = [approvalCard([POST]), decisions([POST], ['approved'])]
        const failing = server({ isError: true })
        const run = ctx()
        await askingMcp(failing, run).call('x_create_post', POST_ARGS)
        const pooled = server()
        const asking = askingMcp(pooled, run)
        await asking.call('x_create_post', POST_ARGS)
        const again = await asking.call('x_create_post', POST_ARGS)
        expect(failing.call).toHaveBeenCalledOnce()
        expect(pooled.call).toHaveBeenCalledOnce()
        expect(heldText(again).instruction).toContain('already ran once')
    })

    it('says who can unblock it when the coworker cannot ask', async () => {
        const result = await askingMcp(server(), ctx(false)).call('x_create_post', { text: 'hello' })
        expect(heldText(result).instruction).toContain('Ask before posting')
    })
})

describe('askingRunServers', () => {
    it('leaves a server that does not ask as it is, and drops one that asks without a relay', () => {
        const relay = server()
        const servers = [
            { name: 'x', relay },
            { name: 'github', relay: { ...relay, name: 'github' } },
            { name: 'linear' },
        ] as unknown as RunMcpServer[]
        const out = askingRunServers(servers, askingServers([{ name: 'x', askBeforeWriting: true }, { name: 'linear', askBeforeWriting: true }, { name: 'github' }]), ctx())
        expect(out.map(s => s.name)).toEqual(['x', 'github'])
        expect(out[0]?.relay).not.toBe(relay)
        expect(out[1]).toBe(servers[1])
    })
})
