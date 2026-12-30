// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A default the Chief of Staff changes shows in the app at the end of its turn, not after a reload
// (RER-284).

const mocks = vi.hoisted(() => ({ getAgentContextAction: vi.fn() }))
vi.mock('@/app/api/_actions/agent.actions', () => ({ getAgentContextAction: mocks.getAgentContextAction }))

const pinned = (model: string) => ({ model: { connectionId: 'claude-1', model, effort: null, resolvedConnectionId: 'claude-1', resolvedModel: model, smartRouting: false, ownRoutes: null, loaded: true }, setup: null })

const toolPart = (toolName: string, input: unknown, state = 'output-available', output: unknown = {}) => ({ type: 'dynamic-tool', toolName, toolCallId: `call-${toolName}`, state, input, output })

let roots: Root[] = []

async function settle() {
    for (let i = 0; i < 5; i++) await act(async () => new Promise(resolve => setTimeout(resolve, 0)))
}

// What a model picker of the coworker shows, as long as it stays open.
async function showModelOf(agentId: string): Promise<() => string | null | undefined> {
    const { useAgentContext } = await import('@/hooks/useAgentContext')
    let model: string | null | undefined
    function Picker() {
        model = useAgentContext(agentId).context?.model.model
        return null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    await act(async () => root.render(createElement(Picker)))
    await settle()
    return () => model
}

describe('reReadAgentsChangedBy', () => {
    beforeEach(() => {
        vi.resetModules()
        mocks.getAgentContextAction.mockReset()
    })
    afterEach(() => {
        for (const root of roots) act(() => root.unmount())
        roots = []
        vi.useRealTimers()
    })

    it('reads the model again when the hub did not answer', async () => {
        const unhandled = vi.fn()
        process.on('unhandledRejection', unhandled)
        mocks.getAgentContextAction.mockRejectedValueOnce(new Error('no answer')).mockResolvedValue(pinned('claude-sonnet-5-5'))
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
        const modelOfScout = await showModelOf('scout')
        expect(modelOfScout()).toBeUndefined()

        await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)))
        process.off('unhandledRejection', unhandled)
        expect(modelOfScout()).toBe('claude-sonnet-5-5')
        expect(unhandled).not.toHaveBeenCalled()
    })

    it("shows the model the Chief of Staff gave a coworker without a reload", async () => {
        mocks.getAgentContextAction.mockResolvedValue(pinned('claude-sonnet-5-5'))
        const modelOfMorning = await showModelOf('morning')
        expect(modelOfMorning()).toBe('claude-sonnet-5-5')

        mocks.getAgentContextAction.mockResolvedValue(pinned('gpt-6-luna'))
        const { reReadAgentsChangedBy } = await import('@/hooks/useAgentContext')
        await act(async () => reReadAgentsChangedBy([{ type: 'text' }, toolPart('mcp__rerun__update_agent', { agentId: 'morning', connectionId: 'codex-1', model: 'gpt-6-luna' })]))
        await settle()

        expect(mocks.getAgentContextAction).toHaveBeenCalledTimes(2)
        expect(modelOfMorning()).toBe('gpt-6-luna')
    })

    it('reads every coworker shown again after the workspace default moved', async () => {
        mocks.getAgentContextAction.mockResolvedValue(pinned('claude-sonnet-5-5'))
        await showModelOf('odin')
        await showModelOf('muso')
        mocks.getAgentContextAction.mockClear()

        const { reReadAgentsChangedBy } = await import('@/hooks/useAgentContext')
        await act(async () => reReadAgentsChangedBy([toolPart('set_default_model', { connectionId: 'claude-2', model: 'claude-sonnet-5-5' })]))
        await settle()

        expect(mocks.getAgentContextAction.mock.calls.map(([agentId]) => agentId).sort()).toEqual(['muso', 'odin'])
    })

    it('reads nothing again for a change that failed, another tool, or a coworker no picker shows', async () => {
        mocks.getAgentContextAction.mockResolvedValue(pinned('claude-sonnet-5-5'))
        await showModelOf('morning')
        mocks.getAgentContextAction.mockClear()

        const { reReadAgentsChangedBy } = await import('@/hooks/useAgentContext')
        await act(async () =>
            reReadAgentsChangedBy([
                toolPart('update_agent', { agentId: 'morning', model: 'gpt-6-luna' }, 'output-error'),
                toolPart('update_agent', { agentId: 'morning', model: 'gpt-6-luna' }, 'input-available'),
                toolPart('list_agents', {}),
                toolPart('update_agent', { agentId: 'never-shown', model: 'gpt-6-luna' }),
            ])
        )
        await settle()

        expect(mocks.getAgentContextAction).not.toHaveBeenCalled()
    })

    // RER-1828: asked in its chat, the coworker switches its own model, and its pill follows.
    it('shows the model the agent of the chat switched itself to, and not a switch the hub refused', async () => {
        mocks.getAgentContextAction.mockResolvedValue(pinned('claude-sonnet-5-5'))
        const modelOfScout = await showModelOf('scout')
        const { reReadAgentsChangedBy } = await import('@/hooks/useAgentContext')

        mocks.getAgentContextAction.mockClear()
        await act(async () => reReadAgentsChangedBy([toolPart('set_own_model', { model: 'grok-4.7' }, 'output-available', { error: 'No AI connection of this workspace runs "grok-4.7"' })], { agentId: 'scout' }))
        await act(async () => reReadAgentsChangedBy([toolPart('set_own_model', { model: 'gemini-4-neon' })]))
        await settle()
        expect(mocks.getAgentContextAction).not.toHaveBeenCalled()

        mocks.getAgentContextAction.mockResolvedValue(pinned('gemini-4-neon'))
        await act(async () => reReadAgentsChangedBy([toolPart('set_own_model', { model: 'gemini-4-neon' }, 'output-available', { runsOn: { model: 'gemini-4-neon' } })], { agentId: 'scout' }))
        await settle()
        expect(modelOfScout()).toBe('gemini-4-neon')

        mocks.getAgentContextAction.mockResolvedValue(pinned('gemini-4-pro'))
        await act(async () => reReadAgentsChangedBy([toolPart('tool_call', { tool: 'set_own_model', arguments: { model: 'gemini-4-pro' } }, 'output-available', { runsOn: { model: 'gemini-4-pro' } })], { agentId: 'scout' }))
        await settle()
        expect(modelOfScout()).toBe('gemini-4-pro')
    })

    // The conversation's pick goes with every message and outweighs the agent's own model.
    it('lets the pick of the conversation give way to the model the agent switched to, never to a refused switch', async () => {
        mocks.getAgentContextAction.mockResolvedValue(pinned('claude-sonnet-5-5'))
        const modelOfScout = await showModelOf('scout')
        const { reReadAgentsChangedBy } = await import('@/hooks/useAgentContext')
        const { readAgentModel, useAgentModel } = await import('@/hooks/useAgentModel')
        let select: (next: { connectionId?: string; model?: string }) => void = () => {}
        function Composer() {
            select = useAgentModel('scout', 's1').select
            return null
        }
        const root = createRoot(document.createElement('div'))
        roots.push(root)
        await act(async () => root.render(createElement(Composer)))
        const carried = { connectionId: 'claude-1', model: 'claude-haiku-5-5' }
        act(() => select(carried))
        const own = { agentId: 'scout', conversationId: 's1' }

        await act(async () => reReadAgentsChangedBy([toolPart('set_own_model', { model: 'grok-4.7' }, 'output-available', { error: 'No AI connection of this workspace runs "grok-4.7"' })], own))
        await settle()
        expect(readAgentModel('scout', 's1')).toBe(carried)

        mocks.getAgentContextAction.mockResolvedValue(pinned('gemini-4-neon'))
        await act(async () => reReadAgentsChangedBy([toolPart('tool_call', { tool: 'mcp__rerun__set_own_model', arguments: { model: 'gemini-4-neon' } }, 'output-available', { runsOn: { model: 'gemini-4-neon' } })], own))
        await settle()
        expect(modelOfScout()).toBe('gemini-4-neon')
        expect(readAgentModel('scout', 's1')).toEqual({})
    })
})
