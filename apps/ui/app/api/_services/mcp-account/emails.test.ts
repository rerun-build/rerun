import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase } from '@/test/supabase-fake'

import { listReceivedEmails } from '../received-emails.service'
import { emailTools } from './emails'

const access = vi.hoisted(() => ({ visible: 'all' as 'all' | Set<string>, chiefOfStaff: true }))

vi.mock('server-only', () => ({}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/brand/workspace', async () => ({ workspaceBrand: async () => (await import('@rerun/contracts')).RERUN_BRAND }))
vi.mock('@rerun/cloud/coworker-domain.server', () => ({ verifiedWorkspaceCoworkerDomain: async () => null }))
vi.mock('@/lib/foreman/availability.server', () => ({ workspaceHasChiefOfStaff: vi.fn(async () => access.chiefOfStaff) }))
vi.mock('../received-emails.service', () => ({ listReceivedEmails: vi.fn(async () => ({ emails: [], unreadable: [], before: null })) }))
vi.mock('@/app/api/_auth/access', async importOriginal => ({
    keepVisible: (await importOriginal<typeof import('@/app/api/_auth/access')>()).keepVisible,
    visibleAgentIds: vi.fn(async () => access.visible),
}))

const ACTOR = { kind: 'workspace', workspaceId: 7 } as unknown as Actor

const row = (id: string, over: Record<string, unknown> = {}) => ({
    id, workspace_id: 7, kind: 'coworker', handle: id, name: id, created_at: '2026-12-01T00:00:00Z', disabled_at: null,
    email_local_part: `${id}.k7f2`, email_sender_name: null, email_allowed_senders: [], email_unknown_senders: 'ask', email_level: 'open', ...over,
})

const AGENTS = [
    row('nora', { email_sender_name: 'Nora at Acme', email_allowed_senders: ['@partner.io'], email_unknown_senders: 'ignore' }),
    row('sam', { email_level: 'strict', email_allowed_senders: ['boss@acme.io'] }),
    row('new', { email_local_part: null }),
    row('old', { email_level: 'off', disabled_at: '2026-12-20T00:00:00Z' }),
    row('cos', { kind: 'foreman', name: 'Chief of Staff', email_local_part: 'chief.p3xw' }),
]

const call = (name: string, args: Record<string, unknown> = {}) => emailTools[name]({ actor: ACTOR, workspaceId: 7, args, followerId: null, listConnections: vi.fn() })
const world = (receives = true) => withServiceRole(fakeSupabase(table => ({ data: table === 'agents' ? AGENTS : { coworker_mail_enabled: receives } })))

beforeEach(() => {
    vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'rerun.email')
    access.visible = 'all'
    access.chiefOfStaff = true
})
afterEach(() => vi.unstubAllEnvs())

describe('list_email_settings', () => {
    it('gives the settings of every coworker, the Chief of Staff first, and writes nothing', async () => {
        const db = world()
        expect(await call('list_email_settings')).toEqual({
            workspaceReceives: true,
            coworkers: [
                { agentId: 'foreman', name: 'Chief of Staff', address: 'chief.p3xw@rerun.email', senderName: null, allowedSenders: [], unknownSenders: 'ask', level: 'open' },
                { agentId: 'nora', name: 'nora', address: 'nora.k7f2@rerun.email', senderName: 'Nora at Acme', allowedSenders: ['@partner.io'], unknownSenders: 'ignore', level: 'open' },
                { agentId: 'sam', name: 'sam', address: 'sam.k7f2@rerun.email', senderName: null, allowedSenders: ['boss@acme.io'], unknownSenders: 'ask', level: 'strict' },
                { agentId: 'new', name: 'new', address: null, senderName: null, allowedSenders: [], unknownSenders: 'ask', level: 'open' },
                { agentId: 'old', name: 'old', address: 'old.k7f2@rerun.email', senderName: null, allowedSenders: [], unknownSenders: 'ask', level: 'off', disabled: true },
            ],
        })
        expect(db.writes('agents')).toEqual([])
    })

    it('leaves out a coworker the caller does not reach, and a Chief of Staff the workspace does not have', async () => {
        world(false)
        access.visible = new Set(['nora', 'cos'])
        access.chiefOfStaff = false
        expect(await call('list_email_settings')).toMatchObject({ workspaceReceives: false, coworkers: [{ agentId: 'nora' }] })
        expect(((await call('list_email_settings')) as { coworkers: unknown[] }).coworkers).toHaveLength(1)
    })

    it('says so when the coworkers have no address at all', async () => {
        vi.stubEnv('COWORKER_EMAIL_DOMAIN', '')
        world()
        expect(await call('list_email_settings')).toEqual({ coworkers: [], note: expect.stringContaining('no email address') })
    })
})

describe('list_received_emails', () => {
    it('says that ignored mail is not listed, and keeps the page within its bounds', async () => {
        expect(await call('list_received_emails', { limit: 500, agentId: 'nora' })).toMatchObject({ emails: [], note: expect.stringContaining('kept nowhere') })
        expect(listReceivedEmails).toHaveBeenCalledWith(ACTOR, { limit: 50, agentId: 'nora', before: undefined })
    })
})
