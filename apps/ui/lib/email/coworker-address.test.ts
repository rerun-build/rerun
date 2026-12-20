import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RERUN_BRAND, type Brand } from '@rerun/contracts'

import { fakeSupabase, writeMethodOf } from '@/test/supabase-fake'

const brand = vi.hoisted(() => ({ current: null as Brand | null }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async () => brand.current ?? RERUN_BRAND }))

const { coworkerEmailDomainOf, ensureCoworkerAddress, splitAddress } = await import('./coworker-address')

const AGENCY: Brand = { ...RERUN_BRAND, organizationId: 'org-nordlys', name: 'Nordlys' }

const ROW = { workspace_id: 7, kind: 'coworker', handle: 'nora', name: 'Nora', email_local_part: null, email_sender_name: 'Nora at Acme', email_allowed_senders: ['@clientco.com'], email_unknown_senders: 'ignore' }

beforeEach(() => {
    vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'Rerun.Email')
    vi.stubEnv('ORGANIZATION_EMAIL_FROM_DOMAIN', 'teamhq.cloud')
    brand.current = null
})
afterEach(() => vi.unstubAllEnvs())

describe('ensureCoworkerAddress', () => {
    it('gives a coworker its address once, from its handle and a suffix nobody guesses', async () => {
        const db = fakeSupabase((_table, calls) => {
            const update = calls.find(call => call.method === 'update')
            return writeMethodOf(calls) === 'update' ? { data: { email_local_part: (update?.args[0] as { email_local_part: string }).email_local_part } } : { data: ROW }
        })
        const email = await ensureCoworkerAddress(db.client, 'agent-1')
        expect(email?.address).toMatch(/^nora\.[a-hj-km-np-z2-9]{4}@rerun\.email$/)
        expect(email).toMatchObject({ senderName: 'Nora at Acme', allowedSenders: ['@clientco.com'], unknownSenders: 'ignore' })
        const update = db.chainsOn('agents').find(chain => writeMethodOf(chain))
        expect(update?.find(call => call.method === 'is')?.args).toEqual(['email_local_part', null])
    })

    it('keeps the address it has, through a rename', async () => {
        const db = fakeSupabase(() => ({ data: { ...ROW, name: 'Renamed', handle: 'renamed', email_local_part: 'nora.k7f2' } }))
        expect((await ensureCoworkerAddress(db.client, 'agent-1'))?.address).toBe('nora.k7f2@rerun.email')
        expect(db.writes('agents')).toHaveLength(0)
    })

    it('calls the Chief of Staff chief', async () => {
        const db = fakeSupabase((_table, calls) => (writeMethodOf(calls) ? { data: { email_local_part: (calls.find(call => call.method === 'update')?.args[0] as { email_local_part: string }).email_local_part } } : { data: { ...ROW, kind: 'foreman', handle: null, name: 'Chief of Staff' } }))
        expect((await ensureCoworkerAddress(db.client, 'agent-cos'))?.address).toMatch(/^chief\.[a-z2-9]{4}@rerun\.email$/)
    })

    it('gives nothing when the install sends no mail', async () => {
        vi.stubEnv('COWORKER_EMAIL_DOMAIN', '')
        const db = fakeSupabase(() => ({ data: ROW }))
        expect(await ensureCoworkerAddress(db.client, 'agent-1')).toBeNull()
        expect(db.calls).toHaveLength(0)
    })
})

describe('the domain of a workspace’s coworkers', () => {
    it('is Rerun’s for a workspace of Rerun', async () => {
        expect(await coworkerEmailDomainOf(7)).toBe('rerun.email')
    })

    it('is an organization’s own once verified, else the one its emails share, never Rerun’s', async () => {
        brand.current = AGENCY
        expect(await coworkerEmailDomainOf(7)).toBe('teamhq.cloud')
        brand.current = { ...AGENCY, coworkerEmailDomain: 'agents.nordlys.no' }
        expect(await coworkerEmailDomainOf(7)).toBe('agents.nordlys.no')
        brand.current = AGENCY
        vi.stubEnv('ORGANIZATION_EMAIL_FROM_DOMAIN', '')
        expect(await coworkerEmailDomainOf(7)).toBeNull()
    })

    it('moves a coworker’s address to it, keeping the part before the @', async () => {
        brand.current = { ...AGENCY, coworkerEmailDomain: 'agents.nordlys.no' }
        const db = fakeSupabase(() => ({ data: { ...ROW, email_local_part: 'nora.k7f2' } }))
        expect((await ensureCoworkerAddress(db.client, 'agent-1'))?.address).toBe('nora.k7f2@agents.nordlys.no')
    })

    it('gives no address in an organization that has neither', async () => {
        brand.current = AGENCY
        vi.stubEnv('ORGANIZATION_EMAIL_FROM_DOMAIN', '')
        const db = fakeSupabase(() => ({ data: ROW }))
        expect(await ensureCoworkerAddress(db.client, 'agent-1')).toBeNull()
        expect(db.writes('agents')).toHaveLength(0)
    })
})

describe('splitAddress', () => {
    it('reads both parts of an address, in lowercase', () => {
        expect(splitAddress(' Nora.K7F2@Agents.Nordlys.no ')).toEqual({ localPart: 'nora.k7f2', domain: 'agents.nordlys.no' })
        expect(splitAddress('@rerun.email')).toBeNull()
        expect(splitAddress('nora@')).toBeNull()
    })
})
