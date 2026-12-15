import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, writeMethodOf } from '@/test/supabase-fake'

vi.mock('server-only', () => ({}))

const { ensureCoworkerAddress, localPartOnDomain } = await import('./coworker-address')

const ROW = { kind: 'coworker', handle: 'nora', name: 'Nora', email_local_part: null, email_allowed_senders: ['@clientco.com'], email_unknown_senders: 'ignore' }

beforeEach(() => vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'Rerun.Email'))
afterEach(() => vi.unstubAllEnvs())

describe('ensureCoworkerAddress', () => {
    it('gives a coworker its address once, from its handle and a suffix nobody guesses', async () => {
        const db = fakeSupabase((_table, calls) => {
            const update = calls.find(call => call.method === 'update')
            return writeMethodOf(calls) === 'update' ? { data: { email_local_part: (update?.args[0] as { email_local_part: string }).email_local_part } } : { data: ROW }
        })
        const email = await ensureCoworkerAddress(db.client, 'agent-1')
        expect(email?.address).toMatch(/^nora\.[a-hj-km-np-z2-9]{4}@rerun\.email$/)
        expect(email).toMatchObject({ allowedSenders: ['@clientco.com'], unknownSenders: 'ignore' })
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

describe('localPartOnDomain', () => {
    it('reads the part before the @ of an address on the domain only', () => {
        expect(localPartOnDomain('Nora.K7F2@rerun.email', 'rerun.email')).toBe('nora.k7f2')
        expect(localPartOnDomain('nora.k7f2@rerun.email.evil.com', 'rerun.email')).toBeNull()
        expect(localPartOnDomain('@rerun.email', 'rerun.email')).toBeNull()
    })
})
