import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { DEFAULT_ROLE_PERMISSIONS, type BrainSkill, type PermissionKey } from '@rerun/contracts'
import { legacyPermissions } from '@/lib/auth/role-permissions'

const mocks = vi.hoisted(() => ({
    resolveAgentTarget: vi.fn(),
    getWorkspaceConnection: vi.fn(),
    visibleSpaceIds: vi.fn(),
    dispatchConversationTool: vi.fn(),
    readBrainSkill: vi.fn(),
    listBrainSkills: vi.fn(),
    shareSkillToBrain: vi.fn(),
    deleteBrainSkill: vi.fn(),
    updateBrainSkill: vi.fn(),
    readAudienceDirectory: vi.fn(),
    requireSkillAudience: vi.fn(),
    saveSkillAudience: vi.fn(),
}))

class EngineRequestError extends Error {
    constructor(
        message: string,
        readonly status: number,
    ) {
        super(message)
    }
}
class AccessDeniedError extends Error {
    constructor(readonly code: string) {
        super(code)
    }
}

vi.mock('@/lib/engine/client', () => ({ EngineRequestError, readBrainSkill: mocks.readBrainSkill, listBrainSkills: mocks.listBrainSkills, shareSkillToBrain: mocks.shareSkillToBrain, deleteBrainSkill: mocks.deleteBrainSkill, updateBrainSkill: mocks.updateBrainSkill }))
vi.mock('@/lib/mcp/member', () => ({ memberBehindKey: (actor: Actor) => actor, memberEmailOf: async () => 'ada@octo.test' }))
vi.mock('@/app/api/_auth/signature', () => ({ memberBrainAuthor: async (member: { organizationStaff?: boolean }, email: string | null) => (member.organizationStaff ? 'user:Octocrew' : `user:${email}`) }))
vi.mock('./chat.service', () => ({ resolveAgentTarget: mocks.resolveAgentTarget }))
vi.mock('./workspace-engine.service', async () => ({ getWorkspaceConnection: mocks.getWorkspaceConnection, ...(await import('./no-engine-error')) }))
vi.mock('./mcp-conversations.service', () => ({ dispatchConversationTool: mocks.dispatchConversationTool }))
vi.mock('@/app/api/_auth/access', () => ({ visibleSpaceIds: mocks.visibleSpaceIds, AccessDeniedError }))
vi.mock('@/app/api/_auth/permissions', () => ({
    assertPermission: async (actor: Actor, key: PermissionKey, code = 'missingPermission') => {
        const held = actor.kind === 'user' ? (actor.permissions ?? legacyPermissions(actor.role)) : null
        if (held && !held.has(key)) throw new AccessDeniedError(code)
    },
}))
vi.mock('./brain-skill-audience.service', async importOriginal => ({
    ...(await importOriginal<typeof import('./brain-skill-audience.service')>()),
    readAudienceDirectory: mocks.readAudienceDirectory,
    requireSkillAudience: mocks.requireSkillAudience,
    saveSkillAudience: mocks.saveSkillAudience,
}))

const { dispatchBrainSkillTool } = await import('./mcp-brain-skills.service')

const conn = { baseUrl: 'https://engine.test', apiKey: null }
const MEMBER: Actor = { kind: 'user', userId: 'u-ada', workspaceId: 7, role: 'member', boxScope: 'assigned' }
const ADMIN: Actor = { kind: 'user', userId: 'u-bo', workspaceId: 7, role: 'admin', boxScope: 'all' }
const VIEWER: Actor = { kind: 'user', userId: 'u-cy', workspaceId: 7, role: 'member', boxScope: 'assigned', permissions: new Set(DEFAULT_ROLE_PERMISSIONS.viewer) }

const directory = {
    boxes: [
        { id: 'box-site', name: 'Site' },
        { id: 'box-office', name: 'Office' },
    ],
    coworkers: [
        { id: 'beck', name: 'Beck', handle: null, spaceId: 'box-site', engineAgentId: 'engine-beck' },
        { id: 'assistant', name: 'Assistant', handle: null, spaceId: 'box-site', engineAgentId: 'engine-assistant' },
        { id: 'ivy', name: 'Ivy', handle: null, spaceId: 'box-office', engineAgentId: 'engine-ivy' },
    ],
}

const skill = (audience: BrainSkill['audience'], editors: string[] = []): BrainSkill => ({ slug: 'planning-qc', name: 'Planning QC', description: 'Hold points', body: 'Check.', files: [], author: null, addedAt: '2026-12-01', updatedAt: '2026-12-01', audience, editors, joinLocked: false })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.getWorkspaceConnection.mockResolvedValue(conn)
    mocks.visibleSpaceIds.mockResolvedValue(new Set(['box-site']))
    mocks.readAudienceDirectory.mockResolvedValue(directory)
    mocks.requireSkillAudience.mockResolvedValue(undefined)
    mocks.saveSkillAudience.mockImplementation(async ({ audience }) => skill(audience))
    mocks.resolveAgentTarget.mockResolvedValue({ conn, engineAgentId: 'engine-beck' })
})

describe('set_brain_skill_audience', () => {
    it('changes nothing when coworkers are added to a skill the whole workspace uses', async () => {
        mocks.readBrainSkill.mockResolvedValue(skill(null))
        const out = await dispatchBrainSkillTool(MEMBER, 'set_brain_skill_audience', { slug: 'planning-qc', add: { coworkers: ['assistant'] } })
        expect(out).toMatchObject({ unchanged: true, skill: { audience: { wholeWorkspace: true } } })
        expect(mocks.saveSkillAudience).not.toHaveBeenCalled()
    })

    it('refuses to take someone out of a skill the whole workspace uses without wholeWorkspace false', async () => {
        mocks.readBrainSkill.mockResolvedValue(skill(null))
        await expect(dispatchBrainSkillTool(MEMBER, 'set_brain_skill_audience', { slug: 'planning-qc', remove: { coworkers: ['beck'] } })).rejects.toThrow('wholeWorkspace false')
        expect(mocks.saveSkillAudience).not.toHaveBeenCalled()
    })

    it('narrows a skill of the whole workspace to what is added when wholeWorkspace is false', async () => {
        mocks.readBrainSkill.mockResolvedValue(skill(null))
        await dispatchBrainSkillTool(MEMBER, 'set_brain_skill_audience', { slug: 'planning-qc', wholeWorkspace: false, add: { coworkers: ['assistant'] } })
        expect(mocks.saveSkillAudience).toHaveBeenCalledWith(expect.objectContaining({ audience: { boxes: [], coworkers: ['assistant'] } }))
    })

    it('adds to and takes out of a chosen audience', async () => {
        mocks.readBrainSkill.mockResolvedValue(skill({ boxes: [], coworkers: ['engine-beck'] }))
        await dispatchBrainSkillTool(MEMBER, 'set_brain_skill_audience', { slug: 'planning-qc', add: { boxes: ['box-site'], coworkers: ['assistant'] }, remove: { coworkers: ['beck'] } })
        expect(mocks.saveSkillAudience).toHaveBeenCalledWith(expect.objectContaining({ audience: { boxes: ['box-site'], coworkers: ['assistant'] } }))
    })

    it('refuses a Box or a coworker the member cannot see', async () => {
        mocks.readBrainSkill.mockResolvedValue(skill({ boxes: [], coworkers: [] }))
        await expect(dispatchBrainSkillTool(MEMBER, 'set_brain_skill_audience', { slug: 'planning-qc', add: { coworkers: ['ivy'] } })).rejects.toThrow('Unknown coworker id: ivy')
        await expect(dispatchBrainSkillTool(MEMBER, 'set_brain_skill_audience', { slug: 'planning-qc', add: { boxes: ['box-office'] } })).rejects.toThrow('Unknown Box id: box-office')
        expect(mocks.saveSkillAudience).not.toHaveBeenCalled()
    })
})

describe('share_skill_to_brain', () => {
    it('keeps the coworker it comes from in the audience', async () => {
        mocks.shareSkillToBrain.mockResolvedValue(skill({ boxes: [], coworkers: ['engine-beck', 'engine-assistant'] }))
        await dispatchBrainSkillTool(MEMBER, 'share_skill_to_brain', { agentId: 'beck', slug: 'planning-qc', coworkers: ['assistant'] })
        expect(mocks.shareSkillToBrain).toHaveBeenCalledWith(conn, 'engine-beck', 'planning-qc', 'agent:Beck', { boxes: [], coworkers: ['engine-beck', 'engine-assistant'] })
    })

    it('says the coworker has no such skill when the machine answers 404', async () => {
        mocks.shareSkillToBrain.mockRejectedValue(new EngineRequestError('not found', 404))
        await expect(dispatchBrainSkillTool(MEMBER, 'share_skill_to_brain', { agentId: 'beck', slug: 'nope' })).rejects.toThrow('Coworker "beck" has no skill of its own under "nope". list_skills gives its slugs.')
    })
})

describe('the Chief of Staff in an audience', () => {
    const withChief = { ...directory, coworkers: [...directory.coworkers, { id: 'foreman', name: 'Chief of Staff', handle: null, spaceId: '', engineAgentId: 'foreman' }] }
    beforeEach(() => mocks.readAudienceDirectory.mockResolvedValue(withChief))

    it('is added by the id list_agents gives it, by a member of one Box too', async () => {
        mocks.readBrainSkill.mockResolvedValue(skill({ boxes: [], coworkers: ['engine-beck'] }))
        await dispatchBrainSkillTool(MEMBER, 'set_brain_skill_audience', { slug: 'planning-qc', add: { coworkers: ['foreman'] } })
        expect(mocks.saveSkillAudience).toHaveBeenCalledWith(expect.objectContaining({ audience: { boxes: [], coworkers: ['beck', 'foreman'] } }))
    })

    it('is named in the audience list_brain_skills gives', async () => {
        mocks.listBrainSkills.mockResolvedValue([skill({ boxes: [], coworkers: ['foreman', 'engine-beck'] })])
        const out = (await dispatchBrainSkillTool(MEMBER, 'list_brain_skills', {})) as { skills: { audience: { coworkers: unknown } }[] }
        expect(out.skills[0].audience.coworkers).toEqual([
            { id: 'beck', name: 'Beck' },
            { id: 'foreman', name: 'Chief of Staff' },
        ])
    })

    it('signs a skill it shares as agent:foreman, and keeps itself in its audience', async () => {
        mocks.resolveAgentTarget.mockResolvedValue({ conn, engineAgentId: 'foreman' })
        mocks.shareSkillToBrain.mockResolvedValue(skill({ boxes: [], coworkers: ['foreman', 'engine-beck'] }))
        await dispatchBrainSkillTool(ADMIN, 'share_skill_to_brain', { agentId: 'foreman', slug: 'planning-qc', coworkers: ['beck'] })
        expect(mocks.shareSkillToBrain).toHaveBeenCalledWith(conn, 'foreman', 'planning-qc', 'agent:foreman', { boxes: [], coworkers: ['foreman', 'engine-beck'] })
    })
})

describe('delete_brain_skill', () => {
    it('deletes the skill of the Brain for an admin who confirmed', async () => {
        mocks.deleteBrainSkill.mockResolvedValue(undefined)
        await expect(dispatchBrainSkillTool(ADMIN, 'delete_brain_skill', { slug: 'planning-qc', confirm: true })).resolves.toEqual({ slug: 'planning-qc', deleted: true })
        expect(mocks.deleteBrainSkill).toHaveBeenCalledWith(conn, 'planning-qc')
    })

    it('deletes it for a member, whose role holds brain.approve, as the Brain screen does', async () => {
        mocks.deleteBrainSkill.mockResolvedValue(undefined)
        await expect(dispatchBrainSkillTool(MEMBER, 'delete_brain_skill', { slug: 'planning-qc', confirm: true })).resolves.toEqual({ slug: 'planning-qc', deleted: true })
    })

    it('refuses a role without brain.approve', async () => {
        await expect(dispatchBrainSkillTool(VIEWER, 'delete_brain_skill', { slug: 'planning-qc', confirm: true })).rejects.toMatchObject({ code: 'missingPermission' })
        expect(mocks.deleteBrainSkill).not.toHaveBeenCalled()
    })

    it('asks for confirm before deleting anything', async () => {
        await expect(dispatchBrainSkillTool(ADMIN, 'delete_brain_skill', { slug: 'planning-qc' })).rejects.toThrow('Call again with confirm: true')
        expect(mocks.deleteBrainSkill).not.toHaveBeenCalled()
    })

    it('says the Brain has no such skill when the machine answers 404', async () => {
        mocks.deleteBrainSkill.mockRejectedValue(new EngineRequestError('not found', 404))
        await expect(dispatchBrainSkillTool(ADMIN, 'delete_brain_skill', { slug: 'nope', confirm: true })).rejects.toThrow('No skill "nope" in the Brain')
    })
})

describe('list_brain_skills', () => {
    it('names the coworkers that can edit each skill, among the ones the member sees', async () => {
        mocks.listBrainSkills.mockResolvedValue([skill(null, ['engine-assistant', 'engine-ivy'])])
        const out = (await dispatchBrainSkillTool(MEMBER, 'list_brain_skills', {})) as { skills: { editors: unknown }[] }
        expect(out.skills[0].editors).toEqual([{ id: 'assistant', name: 'Assistant' }])
    })
})

describe('get_brain_skill', () => {
    it('reads the text and the files of a skill of the Brain, with who uses it', async () => {
        mocks.readBrainSkill.mockResolvedValue({ ...skill({ boxes: ['box-site'], coworkers: [] }), body: 'Check the hold points.', files: ['references/points.md'] })
        await expect(dispatchBrainSkillTool(VIEWER, 'get_brain_skill', { slug: 'planning-qc' })).resolves.toMatchObject({
            slug: 'planning-qc',
            body: 'Check the hold points.',
            files: ['references/points.md'],
            audience: { wholeWorkspace: false, boxes: [{ id: 'box-site', name: 'Site' }] },
        })
        expect(mocks.readBrainSkill).toHaveBeenCalledWith(conn, 'planning-qc')
    })

    it('says the Brain has no such skill when the machine answers 404', async () => {
        mocks.readBrainSkill.mockRejectedValue(new EngineRequestError('not found', 404))
        await expect(dispatchBrainSkillTool(MEMBER, 'get_brain_skill', { slug: 'nope' })).rejects.toThrow('No skill "nope" in the Brain')
    })
})

describe('update_brain_skill', () => {
    it('changes the text as the Brain does, signed by the member behind the key', async () => {
        mocks.updateBrainSkill.mockResolvedValue({ ...skill(null), body: 'New text.' })
        const out = (await dispatchBrainSkillTool(MEMBER, 'update_brain_skill', { slug: 'planning-qc', body: 'New text.' })) as { updated: boolean; skill: { body: string } }
        expect(out).toMatchObject({ updated: true, skill: { body: 'New text.' } })
        expect(mocks.updateBrainSkill).toHaveBeenCalledWith(conn, 'planning-qc', { body: 'New text.', description: undefined, author: 'user:ada@octo.test' })
    })

    // RER-1765: the Chief of Staff changes the text of a skill, never who uses it nor who may edit it.
    it('leaves who uses the skill and who may edit it as they were', async () => {
        mocks.updateBrainSkill.mockResolvedValue({ ...skill({ boxes: [], coworkers: ['engine-beck'] }, ['engine-assistant']), body: 'New text.' })
        const out = (await dispatchBrainSkillTool(ADMIN, 'update_brain_skill', { slug: 'planning-qc', body: 'New text.' })) as { skill: { editors: unknown } }
        expect(out.skill.editors).toEqual([{ id: 'assistant', name: 'Assistant' }])
        expect(mocks.updateBrainSkill).toHaveBeenCalledTimes(1)
        expect(mocks.updateBrainSkill.mock.calls[0][2]).not.toHaveProperty('audience')
        expect(mocks.updateBrainSkill.mock.calls[0][2]).not.toHaveProperty('editors')
        expect(mocks.saveSkillAudience).not.toHaveBeenCalled()
        expect(mocks.shareSkillToBrain).not.toHaveBeenCalled()
    })

    it('signs with the brand when the staff of an organization changes it', async () => {
        mocks.updateBrainSkill.mockResolvedValue(skill(null))
        await dispatchBrainSkillTool({ ...ADMIN, organizationStaff: true }, 'update_brain_skill', { slug: 'planning-qc', description: 'Before a pour.' })
        expect(mocks.updateBrainSkill).toHaveBeenCalledWith(conn, 'planning-qc', { body: undefined, description: 'Before a pour.', author: 'user:Octocrew' })
    })

    it('reads a null or empty field as one left out, never as a description to erase', async () => {
        mocks.updateBrainSkill.mockResolvedValue(skill(null))
        await dispatchBrainSkillTool(ADMIN, 'update_brain_skill', { slug: 'planning-qc', body: 'New text.', description: null })
        expect(mocks.updateBrainSkill).toHaveBeenLastCalledWith(conn, 'planning-qc', { body: 'New text.', description: undefined, author: 'user:ada@octo.test' })
        await dispatchBrainSkillTool(ADMIN, 'update_brain_skill', { slug: 'planning-qc', body: null, description: 'Before a pour.' })
        expect(mocks.updateBrainSkill).toHaveBeenLastCalledWith(conn, 'planning-qc', { body: undefined, description: 'Before a pour.', author: 'user:ada@octo.test' })
        await expect(dispatchBrainSkillTool(ADMIN, 'update_brain_skill', { slug: 'planning-qc', body: null, description: '' })).rejects.toThrow('Pass body, description or both')
    })

    it('refuses a call that changes nothing, or empties the text', async () => {
        await expect(dispatchBrainSkillTool(ADMIN, 'update_brain_skill', { slug: 'planning-qc' })).rejects.toThrow('Pass body, description or both')
        await expect(dispatchBrainSkillTool(ADMIN, 'update_brain_skill', { slug: 'planning-qc', body: '  ' })).rejects.toThrow('cannot be empty')
        expect(mocks.updateBrainSkill).not.toHaveBeenCalled()
    })

    it('refuses a role without brain.approve', async () => {
        await expect(dispatchBrainSkillTool(VIEWER, 'update_brain_skill', { slug: 'planning-qc', body: 'x' })).rejects.toMatchObject({ code: 'missingPermission' })
        expect(mocks.updateBrainSkill).not.toHaveBeenCalled()
    })

    it('says the Brain has no such skill when the machine answers 404', async () => {
        mocks.updateBrainSkill.mockRejectedValue(new EngineRequestError('not found', 404))
        await expect(dispatchBrainSkillTool(ADMIN, 'update_brain_skill', { slug: 'nope', body: 'x' })).rejects.toThrow('No skill "nope" in the Brain')
    })
})
