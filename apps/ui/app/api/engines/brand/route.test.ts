import { DEFAULT_WORKSPACE_SETTINGS, FULL_ACCESS, RERUN_BRAND, WORKSPACE_ACCESS_PRESETS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn() }))
vi.mock('@/lib/workspace/features.server', async () => ({ workspaceFeaturesOf: vi.fn(async () => (await import('@rerun/contracts')).DEFAULT_WORKSPACE_SETTINGS.features) }))

const { authenticateEngineToken } = await import('@/app/api/_services/workspace-engine.service')
const { workspaceBrand } = await import('@/lib/brand/workspace')
const { workspaceFeaturesOf } = await import('@/lib/workspace/features.server')
const { GET } = await import('./route')

const ask = (token?: string) => GET(new Request('https://app.example/api/engines/brand', { headers: token ? { authorization: `Bearer ${token}` } : {} }))

describe('GET /api/engines/brand', () => {
    beforeEach(() => {
        vi.mocked(authenticateEngineToken).mockImplementation(async token => (token === 'box-key' ? { workspaceId: 7 } : null))
        vi.mocked(workspaceBrand).mockResolvedValue(RERUN_BRAND)
        vi.mocked(workspaceFeaturesOf).mockResolvedValue(DEFAULT_WORKSPACE_SETTINGS.features)
    })

    it('refuses a key of no machine', async () => {
        expect((await ask()).status).toBe(401)
        expect((await ask('other')).status).toBe(401)
        expect(workspaceBrand).not.toHaveBeenCalled()
    })

    it('answers Rerun', async () => {
        expect(await (await ask('box-key')).json()).toEqual({ name: 'Rerun', whiteLabel: false, supportEmail: null, color: null, iconUrl: null })
    })

    it('answers the organization of the workspace, and nothing more of it', async () => {
        vi.mocked(workspaceBrand).mockResolvedValue({ ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', supportEmail: 'help@nordlys.example', color: '#123456', iconUrl: 'https://cdn.example/nordlys.png', appUrl: 'https://app.nordlys.example' })
        expect(await (await ask('box-key')).json()).toEqual({ name: 'Nordlys', whiteLabel: true, supportEmail: 'help@nordlys.example', color: '#123456', iconUrl: 'https://cdn.example/nordlys.png', chiefOfStaff: false })
        expect(workspaceBrand).toHaveBeenCalledWith(7)
    })

    it('says the organization gave the workspace its Chief of Staff', async () => {
        vi.mocked(workspaceBrand).mockResolvedValue({ ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys' })
        vi.mocked(workspaceFeaturesOf).mockResolvedValue({ ...FULL_ACCESS, chiefOfStaff: true })
        expect(await (await ask('box-key')).json()).toMatchObject({ whiteLabel: true, chiefOfStaff: true })
        expect(workspaceFeaturesOf).toHaveBeenCalledWith(7)
    })

    it('says the organization hides the setup of its coworkers, with or without a brand of its own', async () => {
        vi.mocked(workspaceFeaturesOf).mockResolvedValue(WORKSPACE_ACCESS_PRESETS.useOnly)
        expect(await (await ask('box-key')).json()).toEqual({ name: 'Rerun', whiteLabel: false, supportEmail: null, color: null, iconUrl: null, privateSetup: true, routines: false, triggers: false })
        vi.mocked(workspaceBrand).mockResolvedValue({ ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys' })
        expect(await (await ask('box-key')).json()).toMatchObject({ whiteLabel: true, privateSetup: true })
    })

    it('leaves the rule out where the setup is only read or edited', async () => {
        vi.mocked(workspaceFeaturesOf).mockResolvedValue({ ...FULL_ACCESS, coworkerConfig: 'view' })
        expect(await (await ask('box-key')).json()).not.toHaveProperty('privateSetup')
    })

    it('says the client of the workspace has routines and incoming webhooks off, with or without a brand of its own', async () => {
        vi.mocked(workspaceFeaturesOf).mockResolvedValue({ ...FULL_ACCESS, routines: false, triggers: false })
        expect(await (await ask('box-key')).json()).toMatchObject({ whiteLabel: false, routines: false, triggers: false })
        vi.mocked(workspaceBrand).mockResolvedValue({ ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys' })
        expect(await (await ask('box-key')).json()).toMatchObject({ whiteLabel: true, routines: false, triggers: false })
    })

    it('says the organization closed the credits, with or without a brand of its own, and nothing while they are open', async () => {
        expect(await (await ask('box-key')).json()).not.toHaveProperty('credits')
        vi.mocked(workspaceFeaturesOf).mockResolvedValue({ ...FULL_ACCESS, credits: false })
        expect(await (await ask('box-key')).json()).toMatchObject({ whiteLabel: false, credits: false })
        vi.mocked(workspaceBrand).mockResolvedValue({ ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys' })
        expect(await (await ask('box-key')).json()).toMatchObject({ whiteLabel: true, credits: false })
    })

    it('leaves both out while they are open', async () => {
        vi.mocked(workspaceFeaturesOf).mockResolvedValue({ ...FULL_ACCESS, routines: true, triggers: true })
        const answer = await (await ask('box-key')).json()
        expect(answer).not.toHaveProperty('routines')
        expect(answer).not.toHaveProperty('triggers')
    })
})
