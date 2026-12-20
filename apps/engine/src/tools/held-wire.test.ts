import { describe, expect, it } from 'vitest'
import { heldCallMiddleware } from './held-wire.js'
import { wireOf } from './__fixtures__/wire.js'

const wire = heldCallMiddleware([
    { callTool: 'mcp_call', names: ['linear_list_issues'] },
    { callTool: 'tool_call', names: ['trigger_create', 'request_mcp_sign_in'] },
])

const { received, sent } = wireOf(wire)

const call = (toolName: string, input: unknown, toolCallId = 'c1') => ({ type: 'tool-call', toolCallId, toolName, input: JSON.stringify(input) })

describe('heldCallMiddleware over two call tools', () => {
    it('hands each call to the tool it names, whichever call tool carried it', async () => {
        expect(await received([call('tool_call', { tool: 'trigger_create', arguments: { slug: 'stripe' } }), call('mcp_call', { tool: 'linear_list_issues', arguments: {} }, 'c2')])).toEqual([
            { type: 'tool-call', toolCallId: 'c1', toolName: 'trigger_create', input: '{"slug":"stripe"}' },
            { type: 'tool-call', toolCallId: 'c2', toolName: 'linear_list_issues', input: '{}' },
        ])
    })

    it('takes the name a CLI gives one of the agent’s own tools', async () => {
        expect(await received([call('tool_call', { tool: 'mcp__rerun__trigger_create', arguments: { slug: 'stripe' } })])).toEqual([{ type: 'tool-call', toolCallId: 'c1', toolName: 'trigger_create', input: '{"slug":"stripe"}' }])
    })

    it('leaves a call alone when the tool it names belongs to the other call tool', async () => {
        const part = call('tool_call', { tool: 'linear_list_issues', arguments: {} })
        expect(await received([part])).toEqual([part])
    })

    it('does not stream the input of either call tool', async () => {
        const parts = [{ type: 'tool-input-start', id: 'c1', toolName: 'tool_call' }, { type: 'tool-input-delta', id: 'c1', delta: '{"tool":' }, { type: 'tool-input-end', id: 'c1' }, call('tool_call', { tool: 'trigger_create', arguments: {} })]
        expect(await received(parts)).toEqual([{ type: 'tool-call', toolCallId: 'c1', toolName: 'trigger_create', input: '{}' }])
    })

    it('renames the call a CLI made through its bridge, and the result the CLI streams back for it', async () => {
        const parts = [
            { type: 'tool-input-start', id: 'c1', toolName: 'mcp__rerun__tool_call' },
            { type: 'tool-input-delta', id: 'c1', delta: '{"tool":"trigger_create"' },
            { type: 'tool-input-end', id: 'c1' },
            call('mcp__rerun__tool_call', { tool: 'trigger_create', arguments: { slug: 'stripe' } }),
            { type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__tool_call', result: { ok: true } },
            { type: 'tool-result', toolCallId: 'c9', toolName: 'mcp__rerun__fs_read', result: 'text' },
        ]
        expect(await received(parts)).toEqual([
            { type: 'tool-call', toolCallId: 'c1', toolName: 'mcp__rerun__trigger_create', input: '{"slug":"stripe"}' },
            { type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__trigger_create', result: { ok: true } },
            { type: 'tool-result', toolCallId: 'c9', toolName: 'mcp__rerun__fs_read', result: 'text' },
        ])
    })

    // RER-852: `arguments` is required, so a model may fill it with `{}` and lay the real ones beside `tool`.
    it('takes the arguments laid beside the tool when the arguments object is empty', async () => {
        expect(await received([call('tool_call', { tool: 'trigger_create', arguments: {}, slug: 'stripe' })])).toEqual([{ type: 'tool-call', toolCallId: 'c1', toolName: 'trigger_create', input: '{"slug":"stripe"}' }])
    })

    it('takes the arguments laid beside the tool when the arguments come as empty JSON text', async () => {
        expect(await received([call('tool_call', { tool: 'trigger_create', arguments: '{}', slug: 'stripe' })])).toEqual([{ type: 'tool-call', toolCallId: 'c1', toolName: 'trigger_create', input: '{"slug":"stripe"}' }])
    })

    it('keeps the arguments object over what lies beside it when it is filled', async () => {
        expect(await received([call('tool_call', { tool: 'trigger_create', arguments: { slug: 'a' }, slug: 'b' })])).toEqual([{ type: 'tool-call', toolCallId: 'c1', toolName: 'trigger_create', input: '{"slug":"a"}' }])
    })

    it('leaves under the call tool a call of a CLI that names no tool held back, with its result', async () => {
        const parts = [call('mcp__rerun__tool_call', { tool: 'trigger_explode' }), { type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__tool_call', result: { error: 'x' } }]
        expect(await received(parts)).toEqual(parts)
    })

    it('shows a CLI its earlier calls the way it has to make them', async () => {
        const output = { type: 'text', value: 'ok' }
        const shown = await sent([
            { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'mcp__rerun__trigger_create', input: { slug: 'stripe' } }, { type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__trigger_create', output }] },
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__trigger_create', output }] },
        ])
        expect(shown).toEqual([
            { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'mcp__rerun__tool_call', input: { tool: 'trigger_create', arguments: { slug: 'stripe' } } }, { type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__tool_call', output }] },
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__tool_call', output }] },
        ])
    })

    it('shows the model each call under the call tool it made it through', async () => {
        const output = { type: 'text', value: 'ok' }
        const shown = await sent([
            {
                role: 'assistant',
                content: [
                    { type: 'tool-call', toolCallId: 'c1', toolName: 'trigger_create', input: { slug: 'stripe' } },
                    { type: 'tool-call', toolCallId: 'c2', toolName: 'linear_list_issues', input: {} },
                    { type: 'tool-call', toolCallId: 'c3', toolName: 'fs_read', input: { path: 'a' } },
                ],
            },
            {
                role: 'tool',
                content: [
                    { type: 'tool-result', toolCallId: 'c1', toolName: 'trigger_create', output },
                    { type: 'tool-result', toolCallId: 'c2', toolName: 'linear_list_issues', output },
                    { type: 'tool-result', toolCallId: 'c3', toolName: 'fs_read', output },
                ],
            },
        ])
        expect(shown).toEqual([
            {
                role: 'assistant',
                content: [
                    { type: 'tool-call', toolCallId: 'c1', toolName: 'tool_call', input: { tool: 'trigger_create', arguments: { slug: 'stripe' } } },
                    { type: 'tool-call', toolCallId: 'c2', toolName: 'mcp_call', input: { tool: 'linear_list_issues', arguments: {} } },
                    { type: 'tool-call', toolCallId: 'c3', toolName: 'fs_read', input: { path: 'a' } },
                ],
            },
            {
                role: 'tool',
                content: [
                    { type: 'tool-result', toolCallId: 'c1', toolName: 'tool_call', output },
                    { type: 'tool-result', toolCallId: 'c2', toolName: 'mcp_call', output },
                    { type: 'tool-result', toolCallId: 'c3', toolName: 'fs_read', output },
                ],
            },
        ])
    })
})

// A CLI may leave a tool of the list out of the one its model sees, which then runs it through the call
// tool (RER-1496): a card has to reach the run under its own name, or nobody sees it.
describe('heldCallMiddleware with the tools of the list a CLI runs through its call tool', () => {
    const bridged = wireOf(heldCallMiddleware([{ callTool: 'tool_call', names: ['trigger_create'], listed: ['ask_user'] }]))

    it('renames the call and its result, whatever name the CLI gave the tool', async () => {
        const parts = [call('mcp__rerun__tool_call', { tool: 'mcp_rerun_ask_user', arguments: { question: 'Which one?' } }), { type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__tool_call', result: { status: 'delivered' } }]
        expect(await bridged.received(parts)).toEqual([
            { type: 'tool-call', toolCallId: 'c1', toolName: 'mcp__rerun__ask_user', input: '{"question":"Which one?"}' },
            { type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__ask_user', result: { status: 'delivered' } },
        ])
    })

    it('leaves a call the model made directly as it was in the conversation it is shown', async () => {
        const output = { type: 'json', value: { status: 'delivered' } }
        const direct = [{ role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'mcp__rerun__ask_user', input: { question: 'Which one?' } }] }, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'mcp__rerun__ask_user', output }] }]
        expect(await bridged.sent(direct)).toEqual(direct)
    })
})
