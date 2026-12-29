import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { UserActor } from '@/app/api/_auth/access'
import { AppError } from '@/lib/i18n/action-error'

const mocks = vi.hoisted(() => ({
    supportsBrainPageAccess: vi.fn(),
    readBrainPage: vi.fn(),
    setBrainPageAccess: vi.fn(),
    members: vi.fn(),
    selectAll: vi.fn(),
    identities: vi.fn(),
    brainReaderOf: vi.fn(),
}))

vi.mock('@/lib/engine/client', () => ({ supportsBrainPageAccess: mocks.supportsBrainPageAccess, readBrainPage: mocks.readBrainPage, setBrainPageAccess: mocks.setBrainPageAccess }))
vi.mock('@/app/api/_auth/workspace-members', () => ({ selectWorkspaceMembersWithRole: mocks.members }))
vi.mock('@/app/api/_auth/brain-reader', () => ({ brainReaderOf: mocks.brainReaderOf }))
vi.mock('@/app/api/_services/members.service', () => ({ resolveMemberIdentities: mocks.identities }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectAll: mocks.selectAll }))
vi.mock('@/app/api/_services/brain-skill-audience.service', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_services/brain-skill-audience.service')>()),
    readAudienceDirectory: async () => ({
        coworkers: [
            { id: 'hub-ada', name: 'Ada', handle: null, spaceId: 'b-sales', engineAgentId: 'eng-ada' },
            { id: 'hub-iris', name: 'Iris', handle: null, spaceId: 'b-hidden', engineAgentId: 'eng-iris' },
            { id: 'foreman', name: 'Chief of Staff', handle: null, spaceId: '', engineAgentId: 'foreman' },
        ],
        boxes: [
            { id: 'b-sales', name: 'Sales' },
            { id: 'b-hidden', name: 'HR' },
        ],
    }),
}))

const { readAccessDirectory, saveBrainPageAccess } = await import('./brain-page-access.service')

const conn = { baseUrl: 'http://box', apiKey: 'k' }
const actor: UserActor = { kind: 'user', userId: 'u1', workspaceId: 7, role: 'member', boxScope: 'assigned' }
const detailWith = (access: unknown) => ({ page: { slug: 'salaries', title: 'Salaries', access }, revisions: [] })
const visible = { boxes: new Set(['b-sales']), coworkers: new Set(['hub-ada']) }

beforeEach(() => {
    Object.values(mocks).forEach(mock => mock.mockReset())
    mocks.supportsBrainPageAccess.mockResolvedValue(true)
    mocks.readBrainPage.mockResolvedValue(detailWith(null))
    mocks.setBrainPageAccess.mockImplementation(async (_conn: unknown, _slug: string, access: unknown) => detailWith(access))
    mocks.members.mockResolvedValue({ data: [{ user_id: 'u1' }, { user_id: 'u2' }], error: null })
    mocks.brainReaderOf.mockResolvedValue({ id: 'u1', all: false, boxes: ['b-sales'] })
})

describe('saveBrainPageAccess', () => {
    it("saves the readers in the engine's ids and answers in the hub's", async () => {
        const detail = await saveBrainPageAccess({ conn, actor, slug: 'salaries', access: { members: [], boxes: ['b-sales'], coworkers: ['hub-ada'] }, visible })
        expect(mocks.setBrainPageAccess).toHaveBeenCalledWith(conn, 'salaries', { members: [], boxes: ['b-sales'], coworkers: ['eng-ada'] })
        expect(detail.page.access).toEqual({ members: [], boxes: ['b-sales'], coworkers: ['hub-ada'] })
    })

    it('keeps who reads it among the Boxes and coworkers the person cannot see, and drops who is not a member', async () => {
        mocks.readBrainPage.mockResolvedValue(detailWith({ members: [], boxes: ['b-hidden'], coworkers: ['eng-iris'] }))
        await saveBrainPageAccess({ conn, actor, slug: 'salaries', access: { members: ['u2', 'ghost'], boxes: ['b-sales', 'b-gone'], coworkers: [] }, visible })
        expect(mocks.setBrainPageAccess).toHaveBeenCalledWith(conn, 'salaries', { members: ['u2'], boxes: ['b-sales', 'b-hidden'], coworkers: ['eng-iris'] })
    })

    it('never names the Chief of Staff among the readers of a page', async () => {
        const detail = await saveBrainPageAccess({ conn, actor, slug: 'salaries', access: { members: ['u1'], boxes: [], coworkers: ['hub-ada', 'foreman'] }, visible })
        expect(mocks.setBrainPageAccess).toHaveBeenCalledWith(conn, 'salaries', { members: ['u1'], boxes: [], coworkers: ['eng-ada'] })
        expect(detail.page.access).toEqual({ members: ['u1'], boxes: [], coworkers: ['hub-ada'] })
    })

    it('keeps the person among the readers of a page they would lose', async () => {
        await saveBrainPageAccess({ conn, actor, slug: 'salaries', access: { members: ['u2'], boxes: [], coworkers: [] }, visible })
        expect(mocks.setBrainPageAccess).toHaveBeenCalledWith(conn, 'salaries', { members: ['u2', 'u1'], boxes: [], coworkers: [] })
    })

    it('opens the page to the whole workspace again', async () => {
        mocks.readBrainPage.mockResolvedValue(detailWith({ members: ['u2'], boxes: [], coworkers: [] }))
        await saveBrainPageAccess({ conn, actor, slug: 'salaries', access: null, visible })
        expect(mocks.setBrainPageAccess).toHaveBeenCalledWith(conn, 'salaries', null)
    })

    it('asks for the machine to be updated when it does not keep who reads a page', async () => {
        mocks.supportsBrainPageAccess.mockResolvedValue(false)
        const saving = saveBrainPageAccess({ conn, actor, slug: 'salaries', access: null, visible })
        await expect(saving).rejects.toBeInstanceOf(AppError)
        await expect(saving).rejects.toMatchObject({ code: 'brainPageAccessOutdated' })
        expect(mocks.setBrainPageAccess).not.toHaveBeenCalled()
    })
})

describe('readAccessDirectory', () => {
    beforeEach(() => {
        mocks.members.mockResolvedValue({
            data: [
                { user_id: 'u-admin', role: 'admin', box_scope: 'all', roleRow: null },
                { user_id: 'u-ada', role: 'member', box_scope: 'assigned', roleRow: null },
            ],
            error: null,
        })
        mocks.selectAll.mockImplementation(async (_client: unknown, table: string) => ({
            data:
                table === 'spaces'
                    ? [
                          { id: 'b-hr', workspace_id: 7, visibility: 'restricted' },
                          { id: 'b-fin', workspace_id: 7, visibility: 'restricted' },
                      ]
                    : [{ user_id: 'u-ada', space_id: 'b-hr', access: 'use' }],
            error: null,
        }))
        mocks.identities.mockResolvedValue(new Map([['u-ada', { name: 'Ada', email: 'ada@acme.test', avatarUrl: null }]]))
    })

    it('says which Boxes each member reaches, and who reads every page', async () => {
        const { members } = await readAccessDirectory(7, 'all')
        expect(members).toEqual([
            { id: 'u-admin', name: '', photo: null, reaches: 'all', readsAll: true },
            { id: 'u-ada', name: 'Ada', photo: null, reaches: ['b-hr'], readsAll: false },
        ])
    })

    it('leaves out the Boxes the person choosing cannot see', async () => {
        const { members } = await readAccessDirectory(7, new Set(['b-fin']))
        expect(members.find(member => member.id === 'u-ada')?.reaches).toEqual([])
    })
})
