import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor, UserActor } from '@/app/api/_auth/access'

const mocks = vi.hoisted(() => ({ getAgent: vi.fn(), listWorkspaceConnections: vi.fn(), resolveRunTarget: vi.fn(), setAgentModelAs: vi.fn(), assertToolAllowed: vi.fn() }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveRunTarget: mocks.resolveRunTarget }))
vi.mock('@/app/api/_services/agent-model.service', () => ({ setAgentModelAs: mocks.setAgentModelAs }))
vi.mock('@/app/api/_services/mcp-account.service', () => ({ listWorkspaceConnections: mocks.listWorkspaceConnections }))
vi.mock('@/lib/engine/client', () => ({ getAgent: mocks.getAgent }))
vi.mock('@/lib/workspace/features.server', () => ({ assertToolAllowed: mocks.assertToolAllowed }))

const { isOwnModelHubTool, setOwnModel } = await import('./own-model-hub.service')

const member: Actor = { kind: 'user', userId: 'u1', workspaceId: 7, role: 'member', boxScope: 'all' }
const connection = (patch: object) => ({ id: 'claude', name: 'Claude', provider: 'claude', models: ['claude-opus-5-5'], extraModels: [], createdAt: '', connected: true, credentialRejected: false, planLimits: null, ...patch })
const google = connection({ id: 'google', name: 'Google AI', provider: 'antigravity', models: ['gemini-4-neon', 'gemini-4-pro'] })

describe('set_own_model', () => {
    beforeEach(() => {
        Object.values(mocks).forEach(mock => mock.mockReset())
        mocks.resolveRunTarget.mockResolvedValue({ conn: { host: 'box', workspaceId: 7 }, engineAgentId: 'eng-1' })
        mocks.listWorkspaceConnections.mockResolvedValue({ connections: [connection({}), google, connection({ id: 'gone', name: 'Old key', provider: 'openai', models: ['gpt-6'], connected: false })] })
        mocks.getAgent.mockResolvedValue({ config: { connectionId: 'claude', model: 'claude-opus-5-5', effort: null }, resolvedConnectionId: 'claude', resolvedModel: 'claude-opus-5-5' })
        mocks.setAgentModelAs.mockResolvedValue({ config: { connectionId: 'google', provider: 'antigravity', model: 'gemini-4-neon', effort: null }, resolvedConnectionId: 'google', resolvedProvider: 'antigravity', resolvedModel: 'gemini-4-neon' })
    })

    it('is the hub tool of that name only', () => {
        expect([isOwnModelHubTool('set_own_model'), isOwnModelHubTool('update_agent')]).toEqual([true, false])
    })

    it('saves a model the workspace runs as the caller\'s own, with the right of the member who asked', async () => {
        const out = (await setOwnModel('a1', member, { model: 'gemini-4-neon' })) as { runsOn: { connectionId: string; model: string } }
        expect(mocks.assertToolAllowed).toHaveBeenCalledWith(member, 'set_own_model', { model: 'gemini-4-neon' })
        expect(mocks.resolveRunTarget).toHaveBeenCalledWith('a1', 'coworkers.edit', member)
        expect(mocks.setAgentModelAs).toHaveBeenCalledWith(member, 'a1', expect.objectContaining({ connectionId: 'google', model: 'gemini-4-neon' }))
        expect(out.runsOn).toMatchObject({ connectionId: 'google', model: 'gemini-4-neon' })
    })

    it('takes the connection named with the model', async () => {
        await setOwnModel('foreman', member, { model: 'gemini-4-pro', connectionId: 'google' })
        expect(mocks.setAgentModelAs).toHaveBeenCalledWith(member, 'foreman', expect.objectContaining({ connectionId: 'google', model: 'gemini-4-pro' }))
    })

    it('picks the one signed-in connection when a signed-out one serves the model too', async () => {
        const signedOut = connection({ id: 'google-old', name: 'Old Google', provider: 'antigravity', models: ['gemini-4-neon'], connected: false })
        mocks.listWorkspaceConnections.mockResolvedValue({ connections: [connection({}), google, signedOut] })
        mocks.getAgent.mockResolvedValue({ config: { connectionId: 'google-old', model: 'gemini-4-neon', effort: null }, resolvedConnectionId: 'google-old', resolvedModel: 'gemini-4-neon' })
        await setOwnModel('a1', member, { model: 'gemini-4-neon' })
        expect(mocks.setAgentModelAs).toHaveBeenCalledWith(member, 'a1', expect.objectContaining({ connectionId: 'google', model: 'gemini-4-neon' }))
    })

    it('refuses a model no connection runs, lists what can run, and changes nothing', async () => {
        const message = await setOwnModel('a1', member, { model: 'grok-4.7' }).then(() => '', (err: Error) => err.message)
        expect(message).toMatch(/nothing was changed/)
        expect(message).toMatch(/Google AI \(connectionId google\): gemini-4-neon, gemini-4-pro/)
        expect(message).not.toMatch(/gpt-6/)
        expect(mocks.setAgentModelAs).not.toHaveBeenCalled()
    })

    it('refuses a connection that does not serve the model, with the list', async () => {
        await expect(setOwnModel('a1', member, { model: 'gemini-4-neon', connectionId: 'claude' })).rejects.toThrow(/does not serve "gemini-4-neon".*Nothing was changed. What this workspace can run: Claude/)
        expect(mocks.setAgentModelAs).not.toHaveBeenCalled()
    })

    it('changes nothing for a run nobody speaks for', async () => {
        await expect(setOwnModel('a1', { kind: 'workspace', workspaceId: 7 }, { model: 'gemini-4-neon' })).rejects.toThrow(/Only the person you chat with/)
        await expect(setOwnModel('a1', { kind: 'workspace', workspaceId: 7, limitedTo: member as UserActor }, { model: 'gemini-4-neon' })).rejects.toThrow(/Only the person you chat with/)
        expect(mocks.resolveRunTarget).not.toHaveBeenCalled()
    })

    it('stops where the member may not change the model or the organization closed the choice', async () => {
        mocks.resolveRunTarget.mockRejectedValue(new Error('boxManagerOnly'))
        await expect(setOwnModel('a1', member, { model: 'gemini-4-neon' })).rejects.toThrow('boxManagerOnly')
        mocks.assertToolAllowed.mockRejectedValue(new Error('featureUnavailable'))
        await expect(setOwnModel('a1', member, { model: 'gemini-4-neon' })).rejects.toThrow('featureUnavailable')
        expect(mocks.setAgentModelAs).not.toHaveBeenCalled()
    })
})
