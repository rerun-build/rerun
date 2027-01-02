import { mobileApi, type AddonSummary } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { AddonView } from '@/components/addons/addon'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase } from '@/test/supabase-fake'

// Settings › Add-ons on the phone. What reads and saves an add-on has its own tests: here, what the
// routes answer the app and what they ask to save.
const reads = vi.hoisted(() => ({ readAddons: vi.fn(), readMachineAddons: vi.fn() }))
const saveAddon = vi.hoisted(() => vi.fn())
const state = vi.hoisted(() => ({ ctx: null as WorkspaceContext | null }))

vi.mock('@/app/api/_services/addons.service', () => reads)
vi.mock('@/app/api/_services/addon-changes.service', () => ({ saveAddon }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))

const NORA = '8a1e4f2b-6c3d-4e5a-9b0c-7d2f1e3a4b5c'
const ACCOUNT = '3f6d2c1a-9b7e-4d8f-a2c5-1e0b9d8c7a61'

const linkedin: AddonView = {
    slug: 'linkedin',
    connected: true,
    accounts: [{ id: ACCOUNT, name: 'Ada Lovelace', status: 'connected' }],
    coworkers: [{ id: NORA, name: 'Nora', accountId: ACCOUNT, events: ['message'] }],
    team: [{ id: 'foreman', name: 'Chief of Staff', locked: true }, { id: NORA, name: 'Nora' }],
    rules: { askBeforePosting: true },
    cost: { kind: 'monthly', slot: 'linkedin_slot', unit: 'account' },
}
const email: AddonView = {
    slug: 'email',
    connected: true,
    base: 'rerun.email',
    accounts: [],
    everyCoworker: true,
    coworkers: [{ id: NORA, name: 'Nora', detail: 'nora@rerun.email', events: [], mail: 'strict' }],
    team: [],
    rules: { receivesMail: false },
    cost: { kind: 'included' },
}
const meetings: AddonView = { slug: 'meetings', connected: true, machine: 'off', accounts: [], everyCoworker: true, coworkers: [], team: [], rules: {}, cost: { kind: 'included' } }

const read = async (part: 'hub' | 'machine', client?: string) => {
    const { GET } = await import('@/app/api/v1/addons/route')
    const answer = await expectContract(mobileApi.getAddons, await callRoute(GET, mobileApi.getAddons, { query: { part }, client }))
    return (answer as { addons: AddonSummary[] }).addons
}

const setEvents = async (addon: string, id: string, body: { accountId: string | null; events: AddonSummary['coworkers'][number]['events'] }) => {
    const { PUT } = await import('@/app/api/v1/addons/[addon]/coworkers/[id]/events/route')
    return callRoute(PUT, mobileApi.setAddonEvents, { params: { addon, id }, body })
}

const setCoworker = async (addon: string, id: string, body: { accountId: string; on: boolean }) => {
    const { PUT } = await import('@/app/api/v1/addons/[addon]/coworkers/[id]/route')
    return callRoute(PUT, mobileApi.setAddonCoworker, { params: { addon, id }, body })
}

describe('the add-ons on the phone', { timeout: 30_000 }, () => {
    beforeEach(() => {
        vi.clearAllMocks()
        state.ctx = contractContext(fakeSupabase())
        reads.readAddons.mockResolvedValue([linkedin, email])
        reads.readMachineAddons.mockResolvedValue([meetings])
    })

    it('reads who uses each, what wakes them and how each is paid, without the rules nor the monthly amount', async () => {
        expect(await read('hub')).toEqual([
            { slug: 'linkedin', connected: true, machine: null, accounts: linkedin.accounts, everyCoworker: false, receivesMail: null, cost: { kind: 'monthly', rates: [] }, team: [{ id: 'foreman', name: 'Chief of Staff', locked: true }, { id: NORA, name: 'Nora', locked: false }], coworkers: [{ id: NORA, name: 'Nora', locked: false, accountId: ACCOUNT, detail: null, events: ['message'], unreached: false, mailLevel: null }] },
            { slug: 'email', connected: true, machine: null, accounts: [], everyCoworker: true, receivesMail: false, cost: { kind: 'included', rates: [] }, team: [], coworkers: [{ id: NORA, name: 'Nora', locked: false, accountId: null, detail: 'nora@rerun.email', events: [], unreached: false, mailLevel: 'off' }] },
        ])
    })

    it('gives what each action on X costs in credits, and no cost where an organization pays', async () => {
        const rates = [{ key: 'post' as const, credits: 1.5 }, { key: 'postWithLink' as const, credits: 20 }]
        reads.readMachineAddons.mockResolvedValue([{ ...meetings, slug: 'x', cost: { kind: 'credits', rates } }])
        reads.readAddons.mockResolvedValue([{ ...linkedin, cost: null }])
        expect(await read('machine')).toMatchObject([{ slug: 'x', cost: { kind: 'credits', rates } }])
        expect(await read('hub')).toMatchObject([{ slug: 'linkedin', cost: null }])
    })

    it('shows Teams to the builds that know it, with the coworkers who may join and not the Chief of Staff', async () => {
        vi.stubEnv('MOBILE_IOS_TEAMS_BUILD', '150')
        reads.readAddons.mockResolvedValue([email, { slug: 'teams', connected: false, accounts: [], coworkers: [], team: linkedin.team, rules: {}, cost: { kind: 'free' } }])
        expect((await read('hub', 'ios/1.6.0 (149)')).map(addon => addon.slug)).toEqual(['email'])
        expect((await read('hub', 'ios/1.6.0 (150)'))[1]).toMatchObject({ slug: 'teams', team: [{ id: NORA, name: 'Nora' }] })
        vi.unstubAllEnvs()
    })

    it('reads apart what only the machine knows', async () => {
        expect(await read('machine')).toMatchObject([{ slug: 'meetings', machine: 'off' }])
        expect(reads.readAddons).not.toHaveBeenCalled()
    })

    it('lends an account to a coworker, and takes it back', async () => {
        await expectContract(mobileApi.setAddonCoworker, await setCoworker('linkedin', 'foreman', { accountId: ACCOUNT, on: true }))
        expect(saveAddon).toHaveBeenLastCalledWith({ kind: 'member', addon: 'linkedin', coworkerId: 'foreman', accountId: ACCOUNT, on: true })
        await setCoworker('x', NORA, { accountId: '12', on: false })
        expect(saveAddon).toHaveBeenLastCalledWith({ kind: 'member', addon: 'x', coworkerId: NORA, accountId: '12', on: false })
    })

    it('lends nothing on an add-on whose account is the coworker itself', async () => {
        const refused = await setCoworker('slack', NORA, { accountId: ACCOUNT, on: true })
        expect(refused.status).toBe(404)
        await expectContract(mobileApi.setAddonCoworker, refused, 404)
        expect(saveAddon).not.toHaveBeenCalled()
    })

    it('sets what wakes a coworker, each add-on in the setting it owns', async () => {
        await expectContract(mobileApi.setAddonEvents, await setEvents('slack', NORA, { accountId: ACCOUNT, events: ['dm', 'command'] }))
        expect(saveAddon).toHaveBeenLastCalledWith({ kind: 'events', addon: 'slack', coworkerId: NORA, accountId: ACCOUNT, events: ['dm'] })
        await setEvents('email', NORA, { accountId: null, events: ['mail'] })
        expect(saveAddon).toHaveBeenLastCalledWith({ kind: 'mail', coworkerId: NORA, level: 'on' })
        await setEvents('meetings', NORA, { accountId: null, events: [] })
        expect(saveAddon).toHaveBeenLastCalledWith({ kind: 'calls', coworkerId: NORA, on: false })
    })

    it('sets the mail level of several coworkers at once, the Chief of Staff included', async () => {
        const { PUT } = await import('@/app/api/v1/addons/email/levels/route')
        const levels = [{ coworkerId: 'foreman', level: 'strict' as const }, { coworkerId: NORA, level: 'strict' as const }]
        await expectContract(mobileApi.setAddonMailLevels, await callRoute(PUT, mobileApi.setAddonMailLevels, { body: { levels } }))
        expect(saveAddon).toHaveBeenLastCalledWith({ kind: 'mailLevels', levels })
        expect(await read('hub')).toMatchObject([{}, { coworkers: [{ mailLevel: 'off' }] }])
    })

    it('answers an add-on that wakes nobody, or an unknown one, as missing', async () => {
        for (const addon of ['x', 'fax']) {
            const refused = await setEvents(addon, NORA, { accountId: ACCOUNT, events: [] })
            await expectContract(mobileApi.setAddonEvents, refused, 404)
        }
        expect(saveAddon).not.toHaveBeenCalled()
    })
})
