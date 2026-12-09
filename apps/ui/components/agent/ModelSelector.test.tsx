// @vitest-environment happy-dom
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { connection, CLAUDE_DEFAULT, modelContext, FAILED_READ, FOLLOWS_CLAUDE, settle, skipAnimations, renderInto, mount, unmount, openPicker, carried, REIMPORT_TIMEOUT } from './ModelSelector.harness'

// The picker writes the model the conversation sends with its messages. One it writes on its own pins
// the conversation: a workspace running on Claude ended up spending its Rerun credit, and being told
// it was used up, after a single failed read of the agent.

const mocks = await vi.hoisted(async () => (await import('./ModelSelector.harness')).createModelSelectorMocks())

vi.mock('@/app/api/_actions/agent.actions', async () => (await import('./ModelSelector.harness')).agentActionsMock(mocks))
vi.mock('@/app/api/_actions/workspace-connection.actions', async () => (await import('./ModelSelector.harness')).connectionActionsMock(mocks))
vi.mock('@/supabase/session/SessionProvider', async () => (await import('./ModelSelector.harness')).sessionMock(mocks))
vi.mock('@rerun/analytics/client', () => ({ track: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }))
vi.mock('@rerun/cloud/billing', async () => (await import('./ModelSelector.harness')).billingMock())
vi.mock('@/hooks/useBoxAccess', async () => (await import('./ModelSelector.harness')).boxAccessMock(mocks))
vi.mock('@/stores/board.store', async () => (await import('./ModelSelector.harness')).boardStoreMock(mocks))

describe('ModelSelector override', REIMPORT_TIMEOUT, () => {
    beforeEach(() => {
        vi.resetModules()
        localStorage.clear()
        mocks.getAgentContextAction.mockReset()
        mocks.listAiConnectionsAction.mockResolvedValue(CLAUDE_DEFAULT)
    })
    afterEach(() => {
        unmount()
    })

    it('writes nothing for an agent that follows a usable Box default', async () => {
        mocks.getAgentContextAction.mockResolvedValue(FOLLOWS_CLAUDE)
        const onReadyChange = vi.fn()
        await mount('follows', onReadyChange)
        expect(await carried('follows')).toEqual({})
        expect(onReadyChange).toHaveBeenLastCalledWith(true)
    })

    it('writes nothing after a failed read of the agent', async () => {
        mocks.getAgentContextAction.mockResolvedValueOnce(FAILED_READ).mockResolvedValue(FOLLOWS_CLAUDE)
        await mount('flaky')
        expect(await carried('flaky')).toEqual({})
    })

    it('leaves an agent following the Box alone when the picker cannot show what the engine resolved', async () => {
        mocks.getAgentContextAction.mockResolvedValue(modelContext({ resolvedConnectionId: 'rerun', resolvedModel: 'rerun-fast' }))
        const onReadyChange = vi.fn()
        await mount('hidden-default', onReadyChange)
        expect(await carried('hidden-default')).toEqual({})
        expect(onReadyChange).toHaveBeenLastCalledWith(true)
    })

    it('repoints a pin that no longer resolves at the Box default, not at Rerun', async () => {
        mocks.getAgentContextAction.mockResolvedValue(modelContext({ connectionId: 'gone', model: 'gpt-6-astra', resolvedConnectionId: 'gone', resolvedModel: 'gpt-6-astra' }))
        await mount('stale-pin')
        expect(await carried('stale-pin')).toEqual({ connectionId: 'claude-1', model: 'claude-sonnet-5-5', effort: null })
    })

    it("repoints a pin removed from its connection at the Box default model, not at the first model of the default's connection", async () => {
        mocks.listAiConnectionsAction.mockResolvedValue({
            connections: [
                connection('rerun', 'rerun', ['rerun-max', 'rerun-fast', 'rerun-smart']),
                { ...connection('chatgpt', 'codex', ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra']), name: 'ChatGPT' },
                { ...connection('commandcode', 'custom', []), name: 'CommandCode', extraModels: ['zai-org/GLM-5.4'] },
            ],
            default: { connectionId: 'chatgpt', model: 'gpt-6.2-sol' },
            opencodeOffered: false,
            customOffered: true,
        })
        mocks.getAgentContextAction.mockResolvedValue(modelContext({ connectionId: 'commandcode', model: 'amazon:ergo-1.0', resolvedConnectionId: 'commandcode', resolvedModel: 'amazon:ergo-1.0' }))
        await mount('removed-pin', undefined, { conversationId: 'conv-1' })
        expect(await carried('removed-pin', 'conv-1')).toEqual({ connectionId: 'chatgpt', model: 'gpt-6.2-sol', effort: null })
    })

    // Fast and Smart are still a Box default on some engines, but no picker offers them any more.
    it('repoints a pin that no longer resolves at its connection default when the picker hides the Box default model', async () => {
        mocks.listAiConnectionsAction.mockResolvedValue({ ...CLAUDE_DEFAULT, default: { connectionId: 'rerun', model: 'rerun-fast' } })
        mocks.getAgentContextAction.mockResolvedValue(modelContext({ connectionId: 'gone', model: 'gpt-6-astra', resolvedConnectionId: 'gone', resolvedModel: 'gpt-6-astra' }))
        await mount('hidden-box-default')
        expect(await carried('hidden-box-default')).toEqual({ connectionId: 'rerun', model: 'rerun-max', effort: null })
    })
})

// What a coworker runs is managed through its Box: someone who only uses it sees every row greyed.
describe('ModelSelector rights', REIMPORT_TIMEOUT, () => {
    const modelRows = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].filter(item => /Sonnet 5.5|Opus 5.5|Workspace default/.test(item.textContent ?? ''))

    beforeEach(() => {
        vi.resetModules()
        localStorage.clear()
        mocks.getAgentContextAction.mockResolvedValue(FOLLOWS_CLAUDE)
        mocks.listAiConnectionsAction.mockResolvedValue(CLAUDE_DEFAULT)
        mocks.updateAgentConfigAction.mockReset()
        mocks.updateAgentConfigAction.mockResolvedValue({ success: true })
    })
    afterEach(() => {
        unmount()
        mocks.canManage = true
        mocks.boardAgentIds = []
    })

    it('greys every row for someone who only uses the coworker', async () => {
        mocks.canManage = false
        mocks.boardAgentIds = ['used']
        await mount('used')
        await openPicker()
        expect(modelRows().length).toBeGreaterThan(2)
        for (const row of modelRows()) expect(row.getAttribute('aria-disabled')).toBe('true')
    })

    // A model the Grok plan refuses: someone who cannot change the coworker's model is not sent to a
    // list where every row is greyed.
    it.each([
        [true, 'Pick another model below.'],
        [false, 'Only an admin or a manager of this Box can pick another model.'],
    ])('words a refused model for someone who can manage the coworker: %s', async (canManage, ending) => {
        mocks.canManage = canManage
        mocks.boardAgentIds = ['refused']
        const grok = { ...connection('grok-1', 'grok', ['grok-a', 'grok-b']), cliModels: { models: ['grok-a'], version: null, outdated: false, capturedAt: '2026-12-01T10:00:00.000Z' } }
        mocks.listAiConnectionsAction.mockResolvedValue({ ...CLAUDE_DEFAULT, connections: [...CLAUDE_DEFAULT.connections, grok] })
        mocks.getAgentContextAction.mockResolvedValue(modelContext({ connectionId: 'grok-1', model: 'grok-b', resolvedConnectionId: 'grok-1', resolvedModel: 'grok-b' }))
        const onRefusedModelChange = vi.fn()
        const { ModelSelector } = await import('@/components/agent/ModelSelector')
        await skipAnimations()
        await renderInto(createElement(ModelSelector, { agentId: 'refused', agentName: 'Ava', onRefusedModelChange }))
        await settle()
        expect(onRefusedModelChange).toHaveBeenLastCalledWith(expect.stringMatching(new RegExp(`Not in your Grok plan\\. ${ending.replace('.', '\\.')}$`)))
    })

    it('leaves the rows open to a manager, with no star anywhere', async () => {
        mocks.boardAgentIds = ['managed']
        await mount('managed')
        await openPicker()
        for (const row of modelRows()) expect(row.getAttribute('aria-disabled')).not.toBe('true')
        expect(document.querySelector('button[aria-label*="default"]')).toBeNull()
    })
})
