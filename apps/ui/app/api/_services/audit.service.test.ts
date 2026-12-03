import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuditEvent } from '@rerun/contracts'

const mocks = vi.hoisted(() => ({
    headers: vi.fn(),
    selectAll: vi.fn(),
    selectMaybeSingle: vi.fn(),
    listMemberProfiles: vi.fn(),
    resolveWorkspaceIdentities: vi.fn(),
    getWorkspaceConnection: vi.fn(),
    recordAuditEvent: vi.fn(),
    listAuditEvents: vi.fn(),
    requireLightSessionActor: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: mocks.headers }))
vi.mock('@/app/api/_auth/access', () => ({ requireLightSessionActor: mocks.requireLightSessionActor }))
vi.mock('@/app/api/_services/members.service', () => ({ listMemberProfiles: mocks.listMemberProfiles, resolveWorkspaceIdentities: mocks.resolveWorkspaceIdentities }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: mocks.getWorkspaceConnection }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async () => ({ name: 'Acme Partners' }) }))
vi.mock('@/lib/engine/client', () => ({
    recordAuditEvent: mocks.recordAuditEvent,
    listAuditEvents: mocks.listAuditEvents,
    EngineRequestError: class EngineRequestError extends Error {
        constructor(
            message: string,
            readonly status: number
        ) {
            super(message)
        }
    },
}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectAll: mocks.selectAll, selectMaybeSingle: mocks.selectMaybeSingle }))

const { AuditNotSupportedError, auditByOf, auditByOfCaller, readWorkspaceAudit, recordAudit, withAuditCall } = await import('./audit.service')
const { EngineRequestError } = await import('@/lib/engine/client')

const conn = { baseUrl: 'http://engine', workspaceId: 7 }
const sent = () => mocks.recordAuditEvent.mock.calls.at(-1)?.[1]

beforeEach(() => {
    vi.clearAllMocks()
    mocks.headers.mockResolvedValue(new Headers())
    mocks.getWorkspaceConnection.mockResolvedValue(conn)
    mocks.recordAuditEvent.mockResolvedValue(undefined)
    mocks.requireLightSessionActor.mockRejectedValue(new Error('no session'))
    mocks.resolveWorkspaceIdentities.mockResolvedValue(new Map([['u1', { id: 'u1', name: 'Ana Ruiz', email: 'ana@acme.com', avatarUrl: null }]]))
    mocks.selectMaybeSingle.mockImplementation(async (_client: unknown, table: string) =>
        table === 'agents' ? { data: { id: 'hub-nova', name: 'Nova', engine_agent_id: 'eng-nova', space_id: 's1' } } : { data: { name: 'Marketing' } },
    )
})

describe('recordAudit', () => {
    it('writes who did it, from the app, with the Box of the coworker it concerns', async () => {
        await recordAudit(7, { kind: 'member', userId: 'u1' }, { action: 'actionApproved', target: 'Send the invoice', about: { engineAgentId: 'eng-nova' } })
        expect(mocks.recordAuditEvent).toHaveBeenCalledWith(conn, {
            action: 'actionApproved',
            actor: { kind: 'member', id: 'u1', name: 'Ana Ruiz', email: 'ana@acme.com' },
            target: 'Send the invoice',
            box: 'Marketing',
            source: 'app',
        })
    })

    it('names a coworker by its engine id, and its call to the hub as a run', async () => {
        mocks.headers.mockResolvedValue(new Headers({ 'x-rerun-agent': 'eng-nova' }))
        await recordAudit(7, { kind: 'coworker', agentId: 'hub-nova' }, { action: 'pagePublished', target: 'Pricing', about: { agentId: 'hub-nova' } })
        expect(sent()).toMatchObject({ actor: { kind: 'coworker', id: 'eng-nova', name: 'Nova' }, box: 'Marketing', source: 'run' })
    })

    it('tells the mobile app and the API apart from the web app', async () => {
        mocks.headers.mockResolvedValue(new Headers({ 'x-rerun-client': 'ios/1.4.0 (52)' }))
        await recordAudit(7, { kind: 'rerun' }, { action: 'vaultAppRemoved', target: 'Notion', box: null })
        expect(sent()).toMatchObject({ actor: { kind: 'rerun' }, source: 'mobile' })

        await withAuditCall({ source: 'api' }, () => recordAudit(7, { kind: 'rerun' }, { action: 'vaultAppRemoved', target: 'Notion', box: null }))
        expect(sent()).toMatchObject({ source: 'api' })
    })

    it('signs what the team of an organization does with its brand', async () => {
        await recordAudit(7, { kind: 'organization' }, { action: 'roleChanged', target: 'Ben', before: 'Member', after: 'Admin' })
        expect(sent()).toMatchObject({ actor: { kind: 'member', id: 'organization', name: 'Acme Partners', email: '' } })
    })

    it('cuts a text too long for the machine instead of losing the line', async () => {
        await recordAudit(7, { kind: 'member', userId: 'u1' }, { action: 'actionApproved', target: 'word '.repeat(200), box: null })
        const target = sent()?.target as string
        expect(target.length).toBeLessThanOrEqual(500)
        expect(target.endsWith('…')).toBe(true)
    })

    it('never throws nor holds the action back when the machine does not answer', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.recordAuditEvent.mockRejectedValue(new Error('engine down'))
        await expect(recordAudit(7, { kind: 'member', userId: 'u1' }, { action: 'roleChanged', target: 'Ben' })).resolves.toBeUndefined()
        expect(error).toHaveBeenCalled()
        error.mockRestore()
    })
})

describe('who the line names', () => {
    const workspace = { kind: 'workspace', workspaceId: 7 } as const
    const member = { kind: 'user', userId: 'u1', workspaceId: 7, role: 'admin', boxScope: 'all', organizationStaff: false } as const

    it('names the coworker that called the hub, or the API key no member stands behind, never Rerun', async () => {
        await withAuditCall({ by: { kind: 'coworker', engineAgentId: 'foreman' } }, async () => expect(auditByOf(workspace)).toEqual({ kind: 'coworker', engineAgentId: 'foreman' }))
        await withAuditCall({ source: 'api', by: { kind: 'apiKey', keyId: 'k1', name: 'Zapier' } }, () => recordAudit(7, auditByOf(workspace), { action: 'vaultAppAdded', target: 'Notion', box: null }))
        expect(sent()).toMatchObject({ actor: { kind: 'apiKey', id: 'k1', name: 'Zapier' }, source: 'api' })
        expect(auditByOf(workspace)).toEqual({ kind: 'rerun' })
    })

    it('names the member signed in when the caller passes only the workspace, as a sign-in callback does', async () => {
        mocks.requireLightSessionActor.mockResolvedValue(member)
        await expect(auditByOfCaller(workspace, { agentId: 'hub-nova' })).resolves.toEqual({ kind: 'member', userId: 'u1' })
        mocks.requireLightSessionActor.mockResolvedValue({ ...member, workspaceId: 8 })
        await expect(auditByOfCaller(workspace, { agentId: 'hub-nova' })).resolves.toEqual({ kind: 'coworker', agentId: 'hub-nova' })
    })
})

describe('readWorkspaceAudit', () => {
    const ctx = { workspace: { id: 7 } } as Parameters<typeof readWorkspaceAudit>[0]
    const range = { from: '2026-11-01T00:00:00.000Z', to: '2026-12-03T00:00:00.000Z' }
    const event = (patch: Partial<AuditEvent>): AuditEvent => ({ id: 'e', at: '2026-12-02T10:00:00.000Z', action: 'soulChanged', actor: { kind: 'rerun' }, target: 'Nova', box: null, source: 'app', ...patch })

    beforeEach(() => {
        mocks.listMemberProfiles.mockResolvedValue([{ id: 'u1', name: 'Ana Ruiz', avatarUrl: 'https://img/ana.png', role: 'admin' }])
        mocks.selectAll.mockImplementation(async (_client: unknown, table: string) =>
            table === 'agents' ? { data: [{ id: 'hub-nova', name: 'Nova', engine_agent_id: 'eng-nova', space_id: 's1' }] } : { data: [{ id: 's1', name: 'Marketing' }] },
        )
    })

    it('shows a member with their photo, and a coworker by its id in the app, in the Box it sits in', async () => {
        mocks.listAuditEvents.mockResolvedValue({
            events: [event({ id: 'e1', actor: { kind: 'coworker', id: 'eng-nova', name: 'Nova' }, source: 'run' }), event({ id: 'e2', action: 'roleChanged', actor: { kind: 'member', id: 'u1', name: 'Ana Ruiz', email: 'ana@acme.com' } })],
            truncated: false,
        })
        const { events } = await readWorkspaceAudit(ctx, range)
        expect(events[0]).toMatchObject({ actor: { kind: 'coworker', id: 'hub-nova' }, box: 'Marketing' })
        expect(events[1].actor).toMatchObject({ kind: 'member', photo: 'https://img/ana.png' })
    })

    it('says so when the machine runs an engine from before the log', async () => {
        mocks.listAuditEvents.mockRejectedValue(new EngineRequestError('not found', 404))
        await expect(readWorkspaceAudit(ctx, range)).rejects.toBeInstanceOf(AuditNotSupportedError)
    })
})
