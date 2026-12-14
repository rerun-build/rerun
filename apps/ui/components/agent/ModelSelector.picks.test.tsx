// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CLAUDE_DEFAULT, connection, modelContext, FOLLOWS_CLAUDE, view, settle, skipAnimations, renderInto, mount, unmount, openPicker, pickModel, carried, REIMPORT_TIMEOUT } from './ModelSelector.harness'

const mocks = await vi.hoisted(async () => (await import('./ModelSelector.harness')).createModelSelectorMocks())

vi.mock('@/app/api/_actions/agent.actions', async () => (await import('./ModelSelector.harness')).agentActionsMock(mocks))
vi.mock('@/app/api/_actions/workspace-connection.actions', async () => (await import('./ModelSelector.harness')).connectionActionsMock(mocks))
vi.mock('@/supabase/session/SessionProvider', async () => (await import('./ModelSelector.harness')).sessionMock(mocks))
vi.mock('@rerun/analytics/client', () => ({ track: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }))
vi.mock('@rerun/cloud/billing', async () => (await import('./ModelSelector.harness')).billingMock())
vi.mock('@/hooks/useBoxAccess', async () => (await import('./ModelSelector.harness')).boxAccessMock(mocks))
vi.mock('@/stores/board.store', async () => (await import('./ModelSelector.harness')).boardStoreMock(mocks))

// A model picked in the chat is the coworker's, in every conversation and on every device (RER-624):
// the pill confirms it, and a save the engine refuses puts the coworker back.
describe("ModelSelector picks the coworker's model", REIMPORT_TIMEOUT, () => {
    const PINNED_SONNET = modelContext({ connectionId: 'claude-1', model: 'claude-sonnet-5-5', resolvedConnectionId: 'claude-1', resolvedModel: 'claude-sonnet-5-5' })
    const PINNED_OPUS = modelContext({ connectionId: 'claude-1', model: 'claude-opus-5-5', resolvedConnectionId: 'claude-1', resolvedModel: 'claude-opus-5-5' })
    const pill = () => view().querySelector('button')!
    const announced = () => view().querySelector('[aria-live="polite"]')!.textContent

    beforeEach(() => {
        vi.resetModules()
        localStorage.clear()
        mocks.getAgentContextAction.mockResolvedValue(PINNED_SONNET)
        mocks.listAiConnectionsAction.mockResolvedValue(CLAUDE_DEFAULT)
        mocks.updateAgentConfigAction.mockReset()
        mocks.updateAgentConfigAction.mockResolvedValue({ success: true })
        mocks.toastError.mockReset()
    })
    afterEach(() => {
        unmount()
    })

    function closeChat() {
        unmount()
    }

    it('saves the pick as the coworker model, and every chat opens on it', async () => {
        await mount('coworker', undefined, { conversationId: 'session-a' })
        await openPicker()
        await pickModel('Opus 5.5')
        expect(mocks.updateAgentConfigAction).toHaveBeenCalledWith('coworker', { connectionId: 'claude-1', model: 'claude-opus-5-5', provider: 'claude' })
        expect(await carried('coworker', 'session-a')).toEqual({})
        expect(pill().textContent).toContain('Opus 5.5')
        closeChat()

        mocks.getAgentContextAction.mockResolvedValue(PINNED_OPUS)
        await mount('coworker', undefined, { conversationId: 'session-b' })
        expect(pill().textContent).toContain('Opus 5.5')
        expect(await carried('coworker', 'session-b')).toEqual({})
    })

    it('says "Default for" the coworker once saved, then the model again', async () => {
        await mount('coworker', undefined, { conversationId: 'session-a' })
        expect(announced()).toBe('')
        await openPicker()
        await pickModel('Opus 5.5')
        expect(announced()).toBe('Default for Ava')
        expect(pill().className).toContain('badge-beam--brand')
        await act(async () => new Promise(resolve => setTimeout(resolve, 2700)))
        expect(announced()).toBe('')
        expect(pill().className).not.toContain('badge-beam--brand')
    })

    it('restarts the confirmation on a burst of picks instead of stacking one per pick', async () => {
        await mount('coworker', undefined, { conversationId: 'session-a' })
        for (const model of ['Opus 5.5', 'Sonnet 5.5', 'Opus 5.5']) {
            await openPicker()
            const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].filter(item => item.textContent?.includes(model)).at(-1)!
            await act(async () => option.click())
            await settle()
        }
        expect(view().querySelectorAll('[aria-live]')).toHaveLength(1)
        // Once in the pill, once in what is announced.
        expect(pill().textContent!.split('Default for Ava')).toHaveLength(3)
        expect(announced()).toBe('Default for Ava')
    })

    it('carries the pick in the chat while the engine saves it', async () => {
        let answer!: (result: { success: boolean }) => void
        mocks.updateAgentConfigAction.mockReturnValue(new Promise(resolve => (answer = resolve)))
        await mount('coworker', undefined, { conversationId: 'session-a' })
        await openPicker()
        await pickModel('Opus 5.5')
        expect(pill().textContent).toContain('Opus 5.5')
        expect((await carried('coworker', 'session-a')).model).toBe('claude-opus-5-5')
        expect(announced()).toBe('')

        await act(async () => answer({ success: true }))
        await settle()
        expect(await carried('coworker', 'session-a')).toEqual({})
        expect(announced()).toBe('Default for Ava')
    })

    it('puts the coworker back, says why and confirms nothing when the engine refuses', async () => {
        mocks.updateAgentConfigAction.mockResolvedValue({ success: false, error: 'Only a manager can change this' })
        await mount('coworker', undefined, { conversationId: 'session-a' })
        await openPicker()
        await pickModel('Opus 5.5')
        expect(pill().textContent).toContain('Sonnet 5.5')
        expect(await carried('coworker', 'session-a')).toEqual({})
        expect(announced()).toBe('')
        expect(mocks.toastError).toHaveBeenCalledWith('Only a manager can change this')
    })

    it('puts the coworker back when the save never reaches the server', async () => {
        mocks.updateAgentConfigAction.mockRejectedValue(new Error('network'))
        await mount('coworker', undefined, { conversationId: 'session-a' })
        await openPicker()
        await pickModel('Opus 5.5')
        expect(pill().textContent).toContain('Sonnet 5.5')
        expect(mocks.toastError).toHaveBeenCalledTimes(1)
    })

    it('keeps a later pick when an earlier save is refused', async () => {
        let refuse!: (result: { success: boolean }) => void
        mocks.updateAgentConfigAction.mockReturnValueOnce(new Promise(resolve => (refuse = resolve))).mockResolvedValueOnce({ success: true })
        mocks.getAgentContextAction.mockResolvedValue(FOLLOWS_CLAUDE)
        await mount('coworker', undefined, { conversationId: 'session-a' })
        await openPicker()
        await pickModel('Opus 5.5')
        await openPicker()
        // "Workspace default" names Sonnet above its own row.
        const sonnet = [...document.querySelectorAll<HTMLElement>('[role="option"]')].filter(item => item.textContent?.includes('Sonnet 5.5')).at(-1)!
        await act(async () => sonnet.click())
        await settle()
        await act(async () => refuse({ success: false }))
        await settle()
        expect(pill().textContent).toContain('Sonnet 5.5')
        expect(pill().textContent).not.toContain('Default ·')
    })
})

// The session of a new chat comes with the answer to its first message, or for General through the
// hub's realtime channel first. A pick made before it is the coworker's model all the same.
describe('ModelSelector when a new chat opens its session', REIMPORT_TIMEOUT, () => {
    const DEAD_PIN = modelContext({ connectionId: 'gone', model: 'gpt-6-astra', resolvedConnectionId: 'gone', resolvedModel: 'gpt-6-astra' })
    const pill = () => view().querySelector('button')!.textContent

    beforeEach(() => {
        vi.resetModules()
        localStorage.clear()
        mocks.getAgentContextAction.mockReset()
        mocks.getAgentContextAction.mockResolvedValue(DEAD_PIN)
        mocks.listAiConnectionsAction.mockResolvedValue(CLAUDE_DEFAULT)
        mocks.updateAgentConfigAction.mockReset()
        mocks.updateAgentConfigAction.mockResolvedValue({ success: true })
    })
    afterEach(() => {
        unmount()
    })

    async function mountTabs() {
        const { ModelSelector } = await import('@/components/agent/ModelSelector')
        const { draftConversationId } = await import('@/hooks/useAgentModel')
        const { useSessionTabs } = await import('@/hooks/useSessionTabs')
        await skipAnimations()
        let tabs!: ReturnType<typeof useSessionTabs>
        function Panel() {
            tabs = useSessionTabs('coworker')
            const tab = tabs.tabs[tabs.activeIndex]
            return createElement(ModelSelector, { key: tab.uid, agentId: 'coworker', agentName: 'Ava', conversationId: tab.id ?? draftConversationId(tab.uid) })
        }
        await renderInto(createElement(Panel))
        await settle()
        return () => tabs
    }

    it('saves a pick made in a new thread as the coworker model', async () => {
        const tabs = await mountTabs()
        await act(async () => tabs().createNew())
        await settle()
        await openPicker()
        await pickModel('Opus 5.5')
        await act(async () => tabs().updateTabByUid(tabs().tabs[1].uid, 'session-a'))
        await settle()
        expect(mocks.updateAgentConfigAction).toHaveBeenCalledWith('coworker', { connectionId: 'claude-1', model: 'claude-opus-5-5', provider: 'claude' })
        expect(pill()).toContain('Opus 5.5')
    })

    // The first message can open the session before the engine answers: the carry moved with it, and
    // has to be cleared, or put back, where it went.
    async function pickThenOpenSession(answer: { success: boolean }) {
        let respond!: (result: { success: boolean }) => void
        mocks.updateAgentConfigAction.mockReturnValueOnce(new Promise(resolve => (respond = resolve)))
        const tabs = await mountTabs()
        await act(async () => tabs().createNew())
        await settle()
        await openPicker()
        await pickModel('Opus 5.5')
        await act(async () => tabs().updateTabByUid(tabs().tabs[1].uid, 'session-a'))
        await settle()
        expect((await carried('coworker', 'session-a')).model).toBe('claude-opus-5-5')
        await act(async () => respond(answer))
        await settle()
    }

    it('clears the carry in the session a new chat opened while the pick was being saved', async () => {
        await pickThenOpenSession({ success: true })
        expect(await carried('coworker', 'session-a')).toEqual({})
        expect(pill()).toContain('Opus 5.5')
    })

    it('puts the coworker back in that session when the save is refused', async () => {
        await pickThenOpenSession({ success: false })
        expect((await carried('coworker', 'session-a')).model).not.toBe('claude-opus-5-5')
        expect(pill()).not.toContain('Opus 5.5')
    })

    it('saves a pick made in General before its session opens', async () => {
        const tabs = await mountTabs()
        await openPicker()
        await pickModel('Opus 5.5')
        await act(async () => tabs().setGeneralSessionId('general-row'))
        await act(async () => tabs().updateTabByUid(tabs().tabs[0].uid, 'general-row'))
        await settle()
        expect(mocks.updateAgentConfigAction).toHaveBeenCalledTimes(1)
        expect(pill()).toContain('Opus 5.5')
    })

    // On Smart routing the pill names the routing only while a route can be picked: with the workspace's
    // switch off every conversation runs on the coworker's model, and the pill names that model.
    it('names Smart routing while a route can be picked, and the model the chat runs on otherwise', async () => {
        const ROUTED = modelContext({ connectionId: 'claude-1', model: 'claude-sonnet-5-5', resolvedConnectionId: 'claude-1', resolvedModel: 'claude-sonnet-5-5', smartRouting: true })
        const route = { id: 'r1', name: 'Code', description: 'asks to write code', examples: [], pick: null, effort: null, template: null }
        mocks.getAgentContextAction.mockResolvedValue(ROUTED)
        mocks.listAiConnectionsAction.mockResolvedValue({ ...CLAUDE_DEFAULT, routingOffered: true, routes: { enabled: true, routes: [route] } })
        await mount('coworker')
        expect(pill()).toContain('Smart routing')
        unmount()

        vi.resetModules()
        mocks.listAiConnectionsAction.mockResolvedValue({ ...CLAUDE_DEFAULT, routingOffered: true, routes: { enabled: false, routes: [route] } })
        await mount('coworker')
        expect(pill()).not.toContain('Smart routing')
        expect(pill()).toContain('Sonnet 5.5')
    })

    // RER-1101: a ChatGPT plan and an OpenAI key serve the same models, and the fallback was the key with
    // no credit left, while every route picked the plan.
    it('names the model and the connection Smart routing falls back to', async () => {
        const route = { id: 'r1', name: 'Code', description: 'asks to write code', examples: [], pick: { connectionId: 'chatgpt-1', model: 'gpt-6-astra' }, effort: null, template: null }
        mocks.getAgentContextAction.mockResolvedValue(modelContext({ connectionId: 'openai-1', model: 'gpt-6-astra', resolvedConnectionId: 'openai-1', resolvedModel: 'gpt-6-astra', smartRouting: true }))
        mocks.listAiConnectionsAction.mockResolvedValue({
            connections: [{ ...connection('chatgpt-1', 'codex', ['gpt-6-astra']), name: 'ChatGPT' }, { ...connection('openai-1', 'openai', ['gpt-6-astra']), name: 'OpenAI' }],
            default: { connectionId: 'chatgpt-1', model: 'gpt-6-astra' },
            opencodeOffered: false,
            customOffered: false,
            routingOffered: true,
            routes: { enabled: true, routes: [route] },
        })
        await mount('foreman')
        await openPicker()
        const smartRow = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(item => item.textContent?.includes('Smart routing'))!
        expect(smartRow.textContent).toContain('Falls back to GPT-6 Astra on OpenAI')
    })

    it.each([
        ['rerun-max', 'Falls back to Rerun'],
        ['rerun-smart', 'Falls back to Rerun Smart'],
    ])('names a Rerun fallback (%s) without the connection, which the model already carries', async (model, line) => {
        const route = { id: 'r1', name: 'Code', description: 'asks to write code', examples: [], pick: { connectionId: 'rerun', model: 'rerun-smart' }, effort: null, template: null }
        mocks.getAgentContextAction.mockResolvedValue(modelContext({ connectionId: 'rerun', model, resolvedConnectionId: 'rerun', resolvedModel: model, smartRouting: true }))
        mocks.listAiConnectionsAction.mockResolvedValue({
            connections: [connection('rerun', 'rerun', ['rerun-max', 'rerun-smart'])],
            default: { connectionId: 'rerun', model: 'rerun-max' },
            opencodeOffered: false,
            customOffered: false,
            routingOffered: true,
            routes: { enabled: true, routes: [route] },
        })
        await mount('foreman')
        await openPicker()
        const smartRow = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(item => item.textContent?.includes('Smart routing'))!
        expect(smartRow.textContent).toContain(line)
        expect(smartRow.textContent).not.toContain(' on Rerun')
    })

    it('names a Rerun fallback as the organization named it, like the rows of the picker', async () => {
        const route = { id: 'r1', name: 'Code', description: 'asks to write code', examples: [], pick: { connectionId: 'rerun', model: 'rerun-max' }, effort: null, template: null }
        mocks.getAgentContextAction.mockResolvedValue(modelContext({ connectionId: 'rerun', model: 'rerun-smart', resolvedConnectionId: 'rerun', resolvedModel: 'rerun-smart', smartRouting: true }))
        mocks.listAiConnectionsAction.mockResolvedValue({
            connections: [{ ...connection('rerun', 'rerun', ['rerun-max', 'rerun-smart']), organizationCatalog: [{ id: 'rerun-max', label: null, description: null }, { id: 'rerun-smart', label: 'Fast', description: null }] }],
            default: { connectionId: 'rerun', model: 'rerun-max' },
            opencodeOffered: false,
            customOffered: false,
            routingOffered: true,
            routes: { enabled: true, routes: [route] },
        })
        await mount('foreman')
        await openPicker()
        const smartRow = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(item => item.textContent?.includes('Smart routing'))!
        expect(smartRow.textContent).toContain('Falls back to Rerun Fast')
    })
})

