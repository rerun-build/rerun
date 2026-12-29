import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RERUN_BRAND, type Brand } from '@rerun/contracts'

import { fakeSupabase, writeMethodOf } from '@/test/supabase-fake'

const brand = vi.hoisted(() => ({ current: null as Brand | null }))
const workspaceDomain = vi.hoisted(() => ({ verified: null as string | null }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async () => brand.current ?? RERUN_BRAND }))
vi.mock('@rerun/cloud/coworker-domain.server', () => ({ verifiedWorkspaceCoworkerDomain: async () => workspaceDomain.verified }))
vi.mock('@/lib/email/client', () => ({ TRANSACTIONAL_FROM: 'Rerun <hey@notifications.rerun.build>', MARKETING_FROM: 'Rerun <hey@marketing.rerun.build>', NEWSLETTER_FROM: 'Rerun <news@marketing.rerun.build>', REPLY_TO: 'help@rerun.build' }))

const { coworkerAddressAvailability, coworkerEmailDomainOf, ensureCoworkerAddress, isAddressTaken, pickedCoworkerAddress, renewCoworkerAddress, splitAddress } = await import('./coworker-address')

const AGENCY: Brand = { ...RERUN_BRAND, organizationId: 'org-nordlys', name: 'Nordlys' }

const ROW = { workspace_id: 7, kind: 'coworker', handle: 'nora', name: 'Nora', email_local_part: null, email_sender_name: 'Nora at Acme', email_allowed_senders: ['@clientco.com'], email_unknown_senders: 'ignore', email_level: 'strict' }

beforeEach(() => {
    vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'Rerun.Email')
    vi.stubEnv('ORGANIZATION_EMAIL_FROM_DOMAIN', 'teamhq.cloud')
    brand.current = null
    workspaceDomain.verified = null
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
        expect(email).toMatchObject({ senderName: 'Nora at Acme', allowedSenders: ['@clientco.com'], unknownSenders: 'ignore', level: 'strict' })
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

describe('renewCoworkerAddress', () => {
    // The agent row as the database holds it, written by the update the function sends.
    function renewing(over: { taken?: boolean } = {}) {
        let localPart = 'nora.k7f2'
        return fakeSupabase((table, calls) => {
            if (table === 'retired_coworker_addresses') return writeMethodOf(calls) ? undefined : { data: [] }
            const update = calls.find(call => call.method === 'update')
            if (update) {
                if (over.taken) return { error: { code: '23505', message: 'duplicate key value violates unique constraint "agents_email_local_part_key"' } }
                localPart = (update.args[0] as { email_local_part: string }).email_local_part
                return { data: { email_local_part: localPart } }
            }
            if (calls.some(call => call.method === 'in')) return { data: [] }
            return { data: { ...ROW, email_local_part: localPart } }
        })
    }

    it('draws a fresh address over the one it had, and retires the old one for good', async () => {
        const db = renewing()
        const email = await renewCoworkerAddress(db.client, 'agent-1')
        expect(email?.address).toMatch(/^nora\.[a-hj-km-np-z2-9]{4}@rerun\.email$/)
        expect(email?.address).not.toBe('nora.k7f2@rerun.email')
        const update = db.chainsOn('agents').find(chain => writeMethodOf(chain))
        expect(update?.filter(call => call.method === 'eq').map(call => call.args)).toContainEqual(['email_local_part', 'nora.k7f2'])
        expect(db.writes('retired_coworker_addresses')[0]?.payload).toMatchObject({ local_part: 'nora.k7f2', workspace_id: 7, replaced: true })
    })

    it('gives up after a few draws another coworker took first, retiring nothing', async () => {
        const db = renewing({ taken: true })
        await expect(renewCoworkerAddress(db.client, 'agent-1')).rejects.toThrow('No free email address')
        expect(db.writes('retired_coworker_addresses')).toHaveLength(0)
    })

    it('replaces nothing for a coworker without an address', async () => {
        const db = fakeSupabase(() => ({ data: ROW }))
        expect(await renewCoworkerAddress(db.client, 'agent-1')).toBeNull()
        expect(db.writes('agents')).toHaveLength(0)
    })
})

describe('the domain of a workspace’s coworkers', () => {
    it('is Rerun’s for a workspace of Rerun', async () => {
        expect(await coworkerEmailDomainOf(7)).toBe('rerun.email')
    })

    it('is the one the workspace verified for its coworkers, keeping the part before the @', async () => {
        workspaceDomain.verified = 'agents.acme.com'
        expect(await coworkerEmailDomainOf(7)).toBe('agents.acme.com')
        const db = fakeSupabase(() => ({ data: { ...ROW, email_local_part: 'nora.k7f2' } }))
        expect((await ensureCoworkerAddress(db.client, 'agent-1'))?.address).toBe('nora.k7f2@agents.acme.com')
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

// The addresses other coworkers have, and those deleted coworkers had (with their workspace).
function takenAddresses(taken: string[], retired: Array<{ local_part: string; workspace_id: number; replaced?: boolean }> = []) {
    return fakeSupabase(table => ({ data: table === 'retired_coworker_addresses' ? retired : taken.map(email_local_part => ({ email_local_part })) }))
}

const OURS = { workspaceId: 7 }

describe('coworkerAddressAvailability', () => {
    it('says a free address is free, in one read of each table', async () => {
        const db = takenAddresses([])
        expect(await coworkerAddressAvailability(db.client, 'arthur', OURS)).toEqual({ available: true, suggestions: [] })
        expect(db.calls.filter(call => call.method === 'select').map(call => call.table).sort()).toEqual(['agents', 'retired_coworker_addresses'])
    })

    it('offers a number, the Box and letters nobody took for a taken one', async () => {
        const db = takenAddresses(['arthur', 'arthur-2'])
        const { available, suggestions } = await coworkerAddressAvailability(db.client, 'arthur', { ...OURS, boxName: 'Sales Team' })
        expect(available).toBe(false)
        expect(suggestions).toHaveLength(3)
        expect(suggestions[0]).toBe('arthur-3')
        expect(suggestions[1]).toBe('arthur.sales-team')
        expect(suggestions[2]).toMatch(/^arthur\.[a-z2-9]{4}$/)
    })

    it('offers the Box even when its name ends on a number', async () => {
        const { suggestions } = await coworkerAddressAvailability(takenAddresses(['arthur']).client, 'arthur', { ...OURS, boxName: 'Sales 2' })
        expect(suggestions.slice(0, 2)).toEqual(['arthur-2', 'arthur.sales-2'])
    })

    it('refuses a reserved name, a mailbox Rerun sends from or what the database would refuse, with free ones instead', async () => {
        for (const localPart of ['postmaster', 'support', 'hey', 'news', 'arthur.', 'Arthur']) {
            const { available, suggestions } = await coworkerAddressAvailability(takenAddresses([]).client, localPart, OURS)
            expect(available, localPart).toBe(false)
            expect(suggestions.length).toBeGreaterThan(0)
        }
    })

    it('never gives another workspace the address of a deleted coworker, and gives it back to its own', async () => {
        const retired = [{ local_part: 'invoices', workspace_id: 9 }]
        expect((await coworkerAddressAvailability(takenAddresses([], retired).client, 'invoices', OURS)).available).toBe(false)
        expect((await coworkerAddressAvailability(takenAddresses([], retired).client, 'invoices', { workspaceId: 9 })).available).toBe(true)
        // RER-1637: replaced by a new address, it is given to nobody again, its own workspace included.
        const replaced = [{ local_part: 'invoices', workspace_id: 9, replaced: true }]
        expect((await coworkerAddressAvailability(takenAddresses([], replaced).client, 'invoices', { workspaceId: 9 })).available).toBe(false)
    })
})

describe('pickedCoworkerAddress', () => {
    it('keeps a free address', async () => {
        expect(await pickedCoworkerAddress(takenAddresses([]).client, 7, 'arthur')).toBe('arthur')
    })

    it('refuses a taken or an invalid one before the coworker exists', async () => {
        await expect(pickedCoworkerAddress(takenAddresses(['arthur']).client, 7, 'arthur')).rejects.toMatchObject({ code: 'coworkerAddressTaken' })
        await expect(pickedCoworkerAddress(takenAddresses([]).client, 7, 'admin')).rejects.toMatchObject({ code: 'coworkerAddressInvalid' })
        await expect(pickedCoworkerAddress(takenAddresses([]).client, 7, 'hey')).rejects.toMatchObject({ code: 'coworkerAddressInvalid' })
        await expect(pickedCoworkerAddress(takenAddresses([], [{ local_part: 'arthur', workspace_id: 9 }]).client, 7, 'arthur')).rejects.toMatchObject({ code: 'coworkerAddressTaken' })
    })

    it('leaves it out when none was picked or the install sends no mail', async () => {
        expect(await pickedCoworkerAddress(takenAddresses([]).client, 7, undefined)).toBeNull()
        vi.stubEnv('COWORKER_EMAIL_DOMAIN', '')
        expect(await pickedCoworkerAddress(takenAddresses(['arthur']).client, 7, 'arthur')).toBeNull()
    })
})

describe('isAddressTaken', () => {
    it('reads the unique index of the addresses only', () => {
        expect(isAddressTaken({ code: '23505', message: 'duplicate key value violates unique constraint "agents_email_local_part_key"' })).toBe(true)
        expect(isAddressTaken({ code: '23505', message: 'duplicate key value violates unique constraint "agents_pkey"' })).toBe(false)
        expect(isAddressTaken(null)).toBe(false)
    })
})
