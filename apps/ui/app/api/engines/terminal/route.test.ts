import { FULL_ACCESS, type TerminalTarget } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

vi.unmock('@/lib/workspace/features.server')
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: vi.fn(), getSessionWorkspace: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn(async (token: string | null) => (token === 'box-key' ? { workspaceId: 7 } : token === 'other-box' ? { workspaceId: 8 } : null)) }))
vi.mock('@/app/api/_services/members.service', () => ({ resolveWorkspaceIdentities: vi.fn(async (_db: unknown, _id: number, ids: string[]) => new Map(ids.map(id => [id, { id, name: 'Claire', email: 'claire@example.com' }]))) }))
vi.mock('@/app/api/_services/desktop.service', () => ({ workspaceSocket: vi.fn(async () => ({ conn: { baseUrl: 'https://engine.test', apiKey: 'box-key' }, socketBase: 'wss://host.test/box/10/desktop/ws' })) }))
vi.mock('@/app/api/_services/audit.service', () => ({ auditSourceOfRequest: async () => 'mobile', recordAudit: vi.fn(async () => {}), withAuditCall: vi.fn((_call: unknown, run: () => unknown) => run()) }))

const { recordAudit, withAuditCall } = await import('@/app/api/_services/audit.service')
const { terminalSocketUrl } = await import('@/app/api/_services/terminal.service')
const { POST } = await import('./route')

const ADMIN = '19910000-0000-4000-8000-00000000000a'
const MEMBER = '19910000-0000-4000-8000-00000000000b'
const OTHER_MEMBER = '19910000-0000-4000-8000-00000000000c'
const STUDIO = '7c8a1c8e-54c5-4c47-9a0e-2f4f4a1f0a11'
const MACHINE: TerminalTarget = { kind: 'machine' }
const COMPUTER: TerminalTarget = { kind: 'computer', computerId: STUDIO }

let tables: Record<string, Record<string, unknown>[]>
let failing: string | null

const member = (user_id: string, role: string, extra = {}) => ({ user_id, workspace_id: 7, role, role_id: null, box_scope: 'assigned', organization_staff: false, roleRow: null, ...extra })

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('FOREMAN_HUB_TOKEN_SECRET', 'hub-secret')
    failing = null
    tables = {
        workspaces: [{ id: 7, organization_id: null, organization_settings: null }],
        workspace_members: [member(ADMIN, 'admin'), member(MEMBER, 'member'), member(OTHER_MEMBER, 'member')],
        remote_computers: [{ id: STUDIO, workspace_id: 7, name: 'Studio PC', linked_by: MEMBER, revoked_at: null }],
    }
    withServiceRole(fakeSupabase((table, calls) => (table === failing ? { data: null, error: { message: 'timeout', code: '57014' } } : tableResolver(tables)(table, calls))))
})
afterEach(() => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
})

async function grantFor(id: string, target: TerminalTarget, anonymous = false): Promise<string> {
    const url = new URL(await terminalSocketUrl(7, { id, anonymous }, target))
    expect(`${url.origin}${url.pathname}`).toBe('wss://host.test/box/10/desktop/ws')
    const claims = JSON.parse(Buffer.from(url.searchParams.get('ticket')!.split('.')[0], 'base64url').toString('utf8'))
    expect(claims).toMatchObject({ aud: 'terminal', exp: expect.any(Number) })
    return claims.grant
}

const ask = (body: unknown, token = 'box-key') => POST(new Request('https://app.example/api/engines/terminal', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }))
const confirmed = async (grant: string, opening = true, token?: string) => (await ask({ grant, opening }, token)).json()

describe('who is given a terminal', () => {
    it('gives a computer to the person who linked it and to who manages the computers, and to no one else', async () => {
        await expect(grantFor(MEMBER, COMPUTER)).resolves.toBeTruthy()
        await expect(grantFor(ADMIN, COMPUTER)).resolves.toBeTruthy()
        await expect(grantFor(OTHER_MEMBER, COMPUTER)).rejects.toMatchObject({ code: 'computersAdminOnly' })
        await expect(grantFor('19910000-0000-4000-8000-0000000000ff', COMPUTER)).rejects.toMatchObject({ code: 'terminalNotAllowed' })
    })

    it('gives the machine to a role that holds it', async () => {
        await expect(grantFor(ADMIN, MACHINE)).resolves.toBeTruthy()
        await expect(grantFor(MEMBER, MACHINE)).rejects.toMatchObject({ code: 'missingPermission' })
    })

    it('keeps the machine from the client of an agency that closed the computers of its coworkers', async () => {
        const open = await grantFor(ADMIN, MACHINE)
        tables.workspaces = [{ id: 7, organization_id: 'org-1', access_profile_id: null, organization_settings: { features: { ...FULL_ACCESS, computer: false } } }]
        expect(await confirmed(open, false)).toEqual({ allowed: false })
        await expect(grantFor(ADMIN, MACHINE)).rejects.toMatchObject({ code: 'featureUnavailable' })
        await expect(grantFor(ADMIN, COMPUTER)).resolves.toBeTruthy()
    })

    it('gives nothing to a visitor without an account, nor on a hub without its secret', async () => {
        await expect(grantFor(ADMIN, MACHINE, true)).rejects.toMatchObject({ code: 'terminalNotAllowed' })
        vi.stubEnv('FOREMAN_HUB_TOKEN_SECRET', '')
        await expect(grantFor(ADMIN, MACHINE)).rejects.toMatchObject({ code: 'terminalNeedsSecret' })
    })
})

describe('POST /api/engines/terminal', () => {
    it('refuses a key of no machine and a question without a grant', async () => {
        expect((await ask({ grant: 'x', opening: true }, 'nobody')).status).toBe(401)
        expect((await ask({ opening: true })).status).toBe(400)
    })

    it('says what the grant opens and for whom, and writes the opening down once', async () => {
        const grant = await grantFor(MEMBER, COMPUTER)
        expect(await confirmed(grant)).toEqual({ allowed: true, target: COMPUTER, author: 'Claire' })
        expect(await confirmed(grant, false)).toMatchObject({ allowed: true })
        expect(recordAudit).toHaveBeenCalledTimes(1)
        expect(recordAudit).toHaveBeenCalledWith(7, { kind: 'member', userId: MEMBER }, { action: 'terminalOpened', target: 'Studio PC' })
        expect(withAuditCall).toHaveBeenCalledWith({ source: 'mobile' }, expect.any(Function))
    })

    it('leaves a job only watched out of the log', async () => {
        const target: TerminalTarget = { ...COMPUTER, jobId: 'j1' }
        expect(await confirmed(await grantFor(MEMBER, target))).toMatchObject({ allowed: true, target })
        expect(recordAudit).not.toHaveBeenCalled()
    })

    it('knows nothing of a grant it did not sign, one that was altered, or one of another workspace', async () => {
        const grant = await grantFor(MEMBER, COMPUTER)
        const [payload, signature] = grant.split('.')
        const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
        const altered = Buffer.from(JSON.stringify({ ...claims, target: MACHINE, personId: ADMIN })).toString('base64url')
        expect(await confirmed(`${altered}.${signature}`)).toEqual({ allowed: false })
        expect(await confirmed('made-up')).toEqual({ allowed: false })
        expect(await confirmed(grant, true, 'other-box')).toEqual({ allowed: false })
    })

    it('never takes the token of a conversation for a grant', async () => {
        const { mintForemanHubToken } = await import('@/lib/foreman/hub-token')
        expect(await confirmed(mintForemanHubToken(7, ADMIN)!)).toEqual({ allowed: false })
    })

    it('opens within its minute only, and keeps vouching for the terminal it opened', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        const grant = await grantFor(MEMBER, COMPUTER)
        vi.setSystemTime(Date.now() + 61_000)
        expect(await confirmed(grant)).toEqual({ allowed: false })
        expect(await confirmed(grant, false)).toMatchObject({ allowed: true })
    })

    it('follows a role taken away, a computer unlinked and a member who left', async () => {
        const machine = await grantFor(ADMIN, MACHINE)
        const computer = await grantFor(MEMBER, COMPUTER)
        tables.workspace_members[0] = member(ADMIN, 'member')
        expect(await confirmed(machine, false)).toEqual({ allowed: false })
        tables.remote_computers = []
        expect(await confirmed(computer, false)).toEqual({ allowed: false })
        tables.workspace_members = []
        expect(await confirmed(computer, false)).toEqual({ allowed: false })
    })

    it('asks to come back rather than refuse when it could not read the answer', async () => {
        const grant = await grantFor(MEMBER, COMPUTER)
        failing = 'workspace_members'
        expect((await ask({ grant, opening: false })).status).toBe(503)
        failing = 'remote_computers'
        expect((await ask({ grant, opening: false })).status).toBe(503)
    })
})
