import { DEFAULT_ROLE_PERMISSIONS, FULL_ACCESS, type DefaultRoleKey } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    selectMaybeSingle: vi.fn(),
    selectAll: vi.fn(),
    selectMany: vi.fn(),
    features: vi.fn(),
}))

vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: vi.fn(), getSessionWorkspace: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/lib/foreman/agent-row', () => ({ ensureForemanAgentRow: async () => 'cos-1' }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectSingle: vi.fn(), selectMaybeSingle: mocks.selectMaybeSingle, selectMaybeSingleWithJoins: vi.fn(), selectMany: mocks.selectMany, selectAll: mocks.selectAll }))
vi.mock('@/lib/workspace/features.server', async () => {
    const { AccessDeniedError } = await import('./access')
    return { FeatureUnavailableError: class extends AccessDeniedError {}, featuresForActor: mocks.features, workspaceFeaturesOf: mocks.features }
})

const { AccessDeniedError, MissingPermissionError, workspaceActor } = await import('./access')
const { appConnectNeed, assertPermissionInSpace, assertPermissionOnAgent, personRunIn, personRunParams, spaceIdsWhereCan } = await import('./permissions')
const { verifyForemanHubToken } = await import('@/lib/foreman/hub-token')
type Actor = import('./access').Actor
type UserActor = import('./access').UserActor

// A person of the given default role, scoped to the Boxes they are named on.
const person = (role: DefaultRoleKey): Actor => ({ kind: 'user', userId: `u-${role}`, workspaceId: 1, role: 'member', boxScope: 'assigned', permissions: new Set(DEFAULT_ROLE_PERMISSIONS[role]) })

const box = { id: 'box-1', workspace_id: 1, visibility: 'restricted' }
const coworker = { id: 'a1', workspace_id: 1, kind: 'coworker', space_id: 'box-1', engine_agent_id: 'e1' }

// The person is named on box-1 at `grant`.
function namedOnTheBox(grant: 'use' | 'manage') {
    mocks.selectMaybeSingle.mockImplementation(async (_client: unknown, table: string) => {
        if (table === 'spaces') return { data: box, error: null }
        if (table === 'agents') return { data: coworker, error: null }
        if (table === 'space_members') return { data: { access: grant }, error: null }
        return { data: null, error: null }
    })
    mocks.selectAll.mockImplementation(async (_client: unknown, table: string) => ({ data: table === 'spaces' ? [box, { id: 'box-2', workspace_id: 1, visibility: 'restricted' }] : [], error: null }))
    mocks.selectMany.mockImplementation(async (_client: unknown, table: string) => ({ data: table === 'space_members' ? [{ space_id: 'box-1', access: grant }] : [], error: null }))
}

beforeEach(() => {
    mocks.selectMaybeSingle.mockReset()
    mocks.selectAll.mockReset()
    mocks.selectMany.mockReset()
    mocks.features.mockReset()
    mocks.features.mockResolvedValue(FULL_ACCESS)
})

describe('a permission of a Box', () => {
    it('refuses a Viewer named `manage` on the Box: the Box never widens the role', async () => {
        namedOnTheBox('manage')
        await expect(assertPermissionOnAgent('a1', 'coworkers.edit', person('viewer'))).rejects.toBeInstanceOf(MissingPermissionError)
        await expect(assertPermissionInSpace('box-1', 'boxes.delete', person('viewer'))).rejects.toBeInstanceOf(MissingPermissionError)
        await expect(assertPermissionInSpace('box-1', 'coworkers.create', person('viewer'))).rejects.toBeInstanceOf(MissingPermissionError)
        await expect(assertPermissionOnAgent('a1', 'apps.connect', person('viewer'))).rejects.toBeInstanceOf(MissingPermissionError)
    })

    it('leaves a Member everything it had in a Box it manages', async () => {
        namedOnTheBox('manage')
        for (const key of ['coworkers.edit', 'coworkers.delete', 'coworkers.share', 'apps.connect', 'coworkers.use', 'conversations.answer', 'publishing.workspace', 'computers.use'] as const) {
            await expect(assertPermissionOnAgent('a1', key, person('member'))).resolves.toMatchObject({ access: 'manage' })
        }
        await expect(assertPermissionInSpace('box-1', 'boxes.delete', person('member'))).resolves.toMatchObject({ access: 'manage' })
        await expect(assertPermissionInSpace('box-1', 'coworkers.create', person('member'))).resolves.toMatchObject({ access: 'manage' })
    })

    it('refuses a Member a change in a Box it only uses, as before', async () => {
        namedOnTheBox('use')
        const refused = assertPermissionOnAgent('a1', 'coworkers.edit', person('member'))
        await expect(refused).rejects.toBeInstanceOf(AccessDeniedError)
        await expect(refused).rejects.not.toBeInstanceOf(MissingPermissionError)
        await expect(assertPermissionOnAgent('a1', 'coworkers.use', person('member'))).resolves.toMatchObject({ access: 'use' })
    })

    it('refuses talking to a coworker and answering its cards to a role without them', async () => {
        namedOnTheBox('use')
        await expect(assertPermissionOnAgent('a1', 'coworkers.use', person('viewer'))).rejects.toBeInstanceOf(MissingPermissionError)
        await expect(assertPermissionOnAgent('a1', 'conversations.answer', person('viewer'))).rejects.toBeInstanceOf(MissingPermissionError)
        await expect(assertPermissionOnAgent('a1', 'conversations.answer', person('billing'))).rejects.toBeInstanceOf(MissingPermissionError)
    })

    it('lets a Manager change every Box without being named on it', async () => {
        namedOnTheBox('use')
        await expect(assertPermissionInSpace('box-1', 'boxes.delete', person('manager'))).resolves.toMatchObject({ access: 'manage' })
        await expect(assertPermissionOnAgent('a1', 'coworkers.edit', person('manager'))).resolves.toMatchObject({ access: 'manage' })
    })
})

describe('the workspace limited to a person', () => {
    it('holds what their role holds in the Box, and nothing the role lacks', async () => {
        for (const grant of ['use', 'manage'] as const) {
            namedOnTheBox(grant)
            for (const role of ['manager', 'member', 'viewer', 'billing'] as const) {
                const limited = workspaceActor(1, person(role) as UserActor)
                for (const key of ['coworkers.edit', 'coworkers.use', 'apps.connect', 'publishing.workspace', 'computers.use'] as const) {
                    const passes = (actor: Actor) => assertPermissionOnAgent('a1', key, actor).then(() => true, () => false)
                    expect([role, grant, key, await passes(limited)]).toEqual([role, grant, key, await passes(person(role))])
                }
                await expect(spaceIdsWhereCan(limited, 'coworkers.create')).resolves.toEqual(await spaceIdsWhereCan(person(role), 'coworkers.create'))
            }
        }
    })

    it('asks their permission to connect an app, where the workspace alone asks the Box', () => {
        expect(appConnectNeed(workspaceActor(1))).toBe('manage')
        expect(appConnectNeed(workspaceActor(1, person('viewer') as UserActor))).toBe('apps.connect')
    })
})

describe('spaceIdsWhereCan', () => {
    it('lists the Boxes where the role and the Box both let it, none for a role without it', async () => {
        namedOnTheBox('manage')
        await expect(spaceIdsWhereCan(person('member'), 'coworkers.create')).resolves.toEqual(new Set(['box-1']))
        await expect(spaceIdsWhereCan(person('viewer'), 'coworkers.create')).resolves.toEqual(new Set())
        await expect(spaceIdsWhereCan(person('manager'), 'coworkers.create')).resolves.toBe('all')
    })

    it('lists nothing once the organization switched the permission off', async () => {
        namedOnTheBox('manage')
        mocks.features.mockResolvedValue({ ...FULL_ACCESS, createCoworkers: false })
        await expect(spaceIdsWhereCan(person('member'), 'coworkers.create')).resolves.toEqual(new Set())
    })

    it('still lists where a coworker may be moved once creating is switched off: a move reads the role alone', async () => {
        namedOnTheBox('manage')
        mocks.features.mockResolvedValue({ ...FULL_ACCESS, createCoworkers: false })
        await expect(spaceIdsWhereCan(person('member'), 'coworkers.create', { roleOnly: true })).resolves.toEqual(new Set(['box-1']))
        await expect(spaceIdsWhereCan(person('viewer'), 'coworkers.create', { roleOnly: true })).resolves.toEqual(new Set())
    })

    it("lists only the coworker's Box for a role that manages every Box, acting through that coworker", async () => {
        namedOnTheBox('use')
        const throughCoworker = { ...person('manager'), throughCoworker: { spaceId: 'box-2' } } as Actor
        await expect(spaceIdsWhereCan(throughCoworker, 'coworkers.create')).resolves.toEqual(new Set(['box-2']))
    })
})

describe('personRunIn', () => {
    it('leaves out a permission of a Box the person does not reach at its level there', () => {
        const run = personRunIn({ permissions: ['coworkers.use', 'coworkers.edit', 'brain.read'] }, 'use')
        expect(run.permissions).toEqual(['coworkers.use', 'brain.read'])
        expect(personRunIn({ permissions: ['coworkers.edit'] }, 'manage').permissions).toEqual(['coworkers.edit'])
        expect(personRunIn({ callableAgentIds: ['a'] }, 'use')).toEqual({ callableAgentIds: ['a'] })
    })
})

describe('personRunParams', () => {
    it("hands a person's run what their role holds once the organization's switches cap it, and a token naming them", async () => {
        vi.stubEnv('FOREMAN_HUB_TOKEN_SECRET', 'test-secret')
        namedOnTheBox('use')
        mocks.features.mockResolvedValue({ ...FULL_ACCESS, brain: false })
        const run = await personRunParams(person('member'))

        expect(run.callableAgentIds).toEqual(['foreman'])
        expect(run.permissions).toContain('coworkers.edit')
        expect(run.permissions).not.toContain('brain.read')
        expect(run.permissions).not.toContain('brain.edit')
        expect(run.permissions).not.toContain('members.invite')
        expect(run.brainReader).toEqual({ id: 'u-member', all: false, boxes: ['box-1'] })
        expect(verifyForemanHubToken(run.hubToken, 1)).toMatchObject({ ws: 1, uid: 'u-member' })
        vi.unstubAllEnvs()
    })

    it('lets an admin read every page of the Brain', async () => {
        namedOnTheBox('use')
        await expect(personRunParams(person('manager'))).resolves.toMatchObject({ brainReader: { id: 'u-manager', all: true, boxes: 'all' } })
    })

    it('hands nothing of a person to a run started by the workspace', async () => {
        await expect(personRunParams({ kind: 'workspace', workspaceId: 1 })).resolves.toEqual({ callableAgentIds: undefined })
    })
})
