import { AuthorizationError } from '@/app/api/_auth/ownership'
import { assertAgentInWorkspace, requireLightSessionActor, visibleAgentIds, type Actor } from '@/app/api/_auth/access'
import { listWorkspacePublished, unpublishInWorkspace, updatePublishedAccess } from '@/lib/services/publish'
import { publishWithThumbnail } from '@/lib/services/publish-thumbnail'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { assertPermission, assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { legacyPermissions } from '@/lib/auth/role-permissions'
import type { PermissionKey } from '@rerun/contracts'
import { listWorkspacePublishedAction, publishFileAction, unpublishLinkAction, updatePublishedAccessAction } from './publish.actions'

vi.mock('@/app/api/_auth/ownership', async () => ({ AuthorizationError: (await vi.importActual<typeof import('@/app/api/_auth/errors')>('@/app/api/_auth/errors')).AuthorizationError, requireWorkspaceContext: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn(), assertPermission: vi.fn(), assertPermissionOnAgent: vi.fn(), contextCan: () => true }))
vi.mock('@/app/api/_auth/access', () => ({
    assertAgentInWorkspace: vi.fn(),
    can: (actor: Actor, key: PermissionKey) => actor.kind === 'workspace' || legacyPermissions(actor.role).has(key),
    requireLightSessionActor: vi.fn(),
    visibleAgentIds: vi.fn(),
}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: true }))
vi.mock('@/lib/services/publish-thumbnail', () => ({ publishWithThumbnail: vi.fn() }))
vi.mock('@/app/api/_services/audit.service', () => ({ auditByOfCaller: () => AUDIT_AUTHOR }))
vi.mock('@/lib/services/publish', async importOriginal => ({
    assertPublishedLinkInReach: (await importOriginal<typeof import('@/lib/services/publish')>()).assertPublishedLinkInReach,
    listPublished: vi.fn(),
    listWorkspacePublished: vi.fn(),
    unpublishFile: vi.fn(),
    unpublishInWorkspace: vi.fn(),
    updatePublishedAccess: vi.fn(),
}))

const AUDIT_AUTHOR = { kind: 'member', userId: 'signed-in' }
const ADMIN: Actor = { kind: 'user', userId: 'user-1', workspaceId: 1, role: 'admin', boxScope: 'all' }
const MEMBER: Actor = { kind: 'user', userId: 'user-2', workspaceId: 1, role: 'member', boxScope: 'assigned' }

describe('publishFileAction', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(assertPermissionOnAgent).mockResolvedValue({ agent: { id: 'agent-1', workspace_id: 1, kind: 'coworker', space_id: 'space', engine_agent_id: 'engine-agent' } } as never)
    })

    it('publishes an owned agent file without a billing entitlement check', async () => {
        vi.mocked(publishWithThumbnail).mockResolvedValue({
            status: 'published',
            url: 'https://file.rerun.test',
            fileUrl: 'https://file.rerun.test/__rerun/raw',
            slug: 'file',
            path: 'report.pdf',
            scope: 'agent',
            kind: 'file',
            contentType: 'application/pdf',
            size: 42,
            title: 'report.pdf',
            access: 'workspace',
            requestedAccess: null,
            dataTables: [],
            message: 'Only the members of this workspace can open it, once signed in.',
        })

        await expect(publishFileAction('agent', 'report.pdf')).resolves.toEqual({
            success: true,
            url: 'https://file.rerun.test',
            slug: 'file',
        })
        expect(assertPermissionOnAgent).toHaveBeenCalledWith('agent', 'publishing.workspace')
        // Under the row the access check read, which the alias of the Chief of Staff resolves to.
        expect(publishWithThumbnail).toHaveBeenCalledWith('agent-1', 'report.pdf', undefined, { audit: AUDIT_AUTHOR })
    })

    it('still refuses publishing when ownership verification fails', async () => {
        vi.mocked(assertPermissionOnAgent).mockRejectedValue(new Error('Agent not found'))

        await expect(publishFileAction('other-agent', 'report.pdf')).resolves.toEqual({
            success: false,
            error: 'Agent not found',
        })
        expect(publishWithThumbnail).not.toHaveBeenCalled()
    })
})

describe('listWorkspacePublishedAction', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(listWorkspacePublished).mockResolvedValue([])
    })

    it('narrows the list to the coworkers a member can see', async () => {
        const visible = new Set(['agent-seen'])
        vi.mocked(requireLightSessionActor).mockResolvedValue(MEMBER)
        vi.mocked(visibleAgentIds).mockResolvedValue(visible)

        await listWorkspacePublishedAction()
        expect(visibleAgentIds).toHaveBeenCalledWith(MEMBER)
        expect(listWorkspacePublished).toHaveBeenCalledWith(1, visible)
    })

    it('gives an admin the whole workspace', async () => {
        vi.mocked(requireLightSessionActor).mockResolvedValue(ADMIN)
        vi.mocked(visibleAgentIds).mockResolvedValue('all')

        await listWorkspacePublishedAction()
        expect(listWorkspacePublished).toHaveBeenCalledWith(1, 'all')
    })
})

describe('links reached by their slug', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(assertPermission).mockReset()
        withServiceRole(fakeSupabase(table => (table === 'published_files' ? { data: { agent_id: 'agent-hidden' } } : undefined)))
    })

    it('refuses a member a link published by a coworker they cannot reach', async () => {
        vi.mocked(requireLightSessionActor).mockResolvedValue(MEMBER)
        vi.mocked(assertAgentInWorkspace).mockRejectedValue(new AuthorizationError('coworkerNotFound'))

        await expect(unpublishLinkAction('report')).resolves.toEqual({ ok: false, error: 'Coworker not found', code: 'coworkerNotFound' })
        await expect(updatePublishedAccessAction('report', { access: 'public' } as never)).resolves.toEqual({ ok: false, error: 'Coworker not found', code: 'coworkerNotFound' })
        expect(assertAgentInWorkspace).toHaveBeenCalledWith('agent-hidden', 'use', MEMBER)
        expect(unpublishInWorkspace).not.toHaveBeenCalled()
        expect(updatePublishedAccess).not.toHaveBeenCalled()
    })

    it('lets a member who uses the coworker unpublish its link', async () => {
        vi.mocked(requireLightSessionActor).mockResolvedValue(MEMBER)
        vi.mocked(assertAgentInWorkspace).mockResolvedValue({ id: 'agent-1', workspace_id: 1, kind: 'coworker', space_id: 'space', engine_agent_id: 'engine-agent' })

        await expect(unpublishLinkAction('report')).resolves.toEqual({ ok: true })
        expect(unpublishInWorkspace).toHaveBeenCalledWith(1, 'report', AUDIT_AUTHOR)
        expect(assertPermission).toHaveBeenCalledWith(MEMBER, 'publishing.workspace')
    })

    it('refuses to take a link down or change it to a role without publishing.workspace', async () => {
        vi.mocked(requireLightSessionActor).mockResolvedValue(MEMBER)
        vi.mocked(assertAgentInWorkspace).mockResolvedValue({ id: 'agent-1', workspace_id: 1, kind: 'coworker', space_id: 'space', engine_agent_id: 'engine-agent' })
        vi.mocked(assertPermission).mockRejectedValue(new AuthorizationError('missingPermission'))

        await expect(unpublishLinkAction('report')).resolves.toMatchObject({ ok: false, code: 'missingPermission' })
        await expect(updatePublishedAccessAction('report', { access: 'public' } as never)).resolves.toMatchObject({ ok: false, code: 'missingPermission' })
        expect(unpublishInWorkspace).not.toHaveBeenCalled()
        expect(updatePublishedAccess).not.toHaveBeenCalled()
    })

    it('lets an admin through without reading the coworker', async () => {
        vi.mocked(requireLightSessionActor).mockResolvedValue(ADMIN)

        await expect(unpublishLinkAction('report')).resolves.toEqual({ ok: true })
        expect(assertAgentInWorkspace).not.toHaveBeenCalled()
        expect(unpublishInWorkspace).toHaveBeenCalledWith(1, 'report', AUDIT_AUTHOR)
    })
})
