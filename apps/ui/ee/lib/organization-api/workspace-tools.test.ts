import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthorizationError } from '@/app/api/_auth/errors'
import { apiCall } from '@/ee/test/organization-api-call'
import { EngineRequestError } from '@/lib/engine/client/errors'
import { AppError } from '@/lib/i18n/action-error'

const mocks = vi.hoisted(() => ({ dispatch: vi.fn(), join: vi.fn(), auditCalls: [] as unknown[] }))
vi.mock('@/app/api/_services/mcp-account.service', () => ({ dispatchAccountTool: mocks.dispatch }))
vi.mock('@/ee/services/organization-staff.service', () => ({ joinOrganizationWorkspaceAsStaff: mocks.join }))
vi.mock('@/app/api/_services/audit.service', () => ({
    withAuditCall: (call: unknown, run: () => Promise<unknown>) => {
        mocks.auditCalls.push(call)
        return run()
    },
}))

const { runAccountTool, WORKSPACE_TOOL_DEFS, workspaceToolAccess } = await import('./workspace-tools')

const owner = apiCall().ctx
const suspended = apiCall({ status: 'suspended' }).ctx

beforeEach(() => {
    vi.clearAllMocks()
    mocks.auditCalls.length = 0
    mocks.join.mockResolvedValue(undefined)
    mocks.dispatch.mockResolvedValue({ ok: true })
})

describe('the workspace tools an organization reaches', () => {
    it('leave the template library and its authoring out', () => {
        const names = WORKSPACE_TOOL_DEFS.map(def => def.name)
        expect(names).toEqual(expect.arrayContaining(['list_skills', 'upsert_skill', 'create_agent', 'list_triggers']))
        for (const template of ['list_templates', 'create_template', 'install_template', 'search_template_library']) expect(names).not.toContain(template)
    })

    it('are read or write as the workspace keys class them', () => {
        expect(workspaceToolAccess('list_skills')).toBe('read')
        expect(workspaceToolAccess('upsert_skill')).toBe('write')
    })
})

describe('runAccountTool', () => {
    it('knows no tool outside its list', async () => {
        await expect(runAccountTool(owner, 'write', 4, 'list_templates', {})).rejects.toMatchObject({ status: 404, code: 'not_found' })
        expect(mocks.dispatch).not.toHaveBeenCalled()
    })

    it('refuses a change to a read key', async () => {
        await expect(runAccountTool(owner, 'read', 4, 'upsert_skill', {})).rejects.toMatchObject({ status: 403, code: 'read_only_key' })
        expect(mocks.join).not.toHaveBeenCalled()
    })

    it('lets a suspended organization read and change nothing', async () => {
        await expect(runAccountTool(suspended, 'write', 4, 'list_skills', {})).resolves.toEqual({ ok: true })
        await expect(runAccountTool(suspended, 'write', 4, 'upsert_skill', {})).rejects.toMatchObject({ status: 403, code: 'organization_suspended' })
    })

    it('runs a tool as the API for the audit log, which the organization signs', async () => {
        await runAccountTool(owner, 'write', 4, 'update_agent', { agentId: 'a1', soul: 'Careful.' })
        expect(mocks.auditCalls).toEqual([{ source: 'api', by: { kind: 'organization' } }])
    })

    it('joins the workspace as staff first, and stops at a workspace outside the organization', async () => {
        mocks.join.mockRejectedValue(new AuthorizationError('workspaceNotFound'))
        await expect(runAccountTool(owner, 'write', 30, 'list_skills', {})).rejects.toBeInstanceOf(AuthorizationError)
        expect(mocks.join).toHaveBeenCalledWith(owner, 30)
        expect(mocks.dispatch).not.toHaveBeenCalled()
    })

    it('hands back the tool’s own words for its arguments as a refusal, and a refusal of the hub as it is', async () => {
        mocks.dispatch.mockRejectedValueOnce(new Error('agentId is required'))
        await expect(runAccountTool(owner, 'write', 4, 'get_agent', {})).rejects.toMatchObject({ status: 422, code: 'refused', message: 'agentId is required' })
        const refusal = new AppError('boxNotFound')
        mocks.dispatch.mockRejectedValueOnce(refusal)
        await expect(runAccountTool(owner, 'write', 4, 'get_agent', {})).rejects.toBe(refusal)
    })

    it('answers what the machine refused as the caller’s to fix, never as an outage', async () => {
        mocks.dispatch.mockRejectedValueOnce(new EngineRequestError('Engine GET /agents/eng-1/skills/x failed: 404', 404))
        await expect(runAccountTool(owner, 'read', 4, 'get_skill', { agentId: 'a1', slug: 'x' })).rejects.toMatchObject({ status: 404, code: 'not_found' })
        mocks.dispatch.mockRejectedValueOnce(new EngineRequestError('Engine POST /brain/skills/share failed: 409', 409))
        await expect(runAccountTool(owner, 'write', 4, 'share_skill_to_brain', { agentId: 'a1', slug: 'x' })).rejects.toMatchObject({ status: 422, code: 'refused', message: expect.stringContaining('(409)') })
        const outage = new EngineRequestError('Engine GET /brain/skills failed: 502', 502)
        mocks.dispatch.mockRejectedValueOnce(outage)
        await expect(runAccountTool(owner, 'read', 4, 'list_brain_skills', {})).rejects.toBe(outage)
    })

    it('gives the reason the machine refused with, and lets its refused key through as an outage', async () => {
        const reason = 'This coworker is switched off and cannot run.'
        mocks.dispatch.mockRejectedValueOnce(new EngineRequestError(`Engine POST /agents/eng-1/sessions failed: 403 {"error":"${reason}"}`, 403, { method: 'POST', path: '/agents/eng-1/sessions', body: { error: reason } }))
        await expect(runAccountTool(owner, 'write', 4, 'send_message', { agentId: 'a1', message: 'hi' })).rejects.toMatchObject({ status: 422, code: 'refused', message: reason })
        const keyRefused = new EngineRequestError('Engine GET /brain/skills failed: 401', 401)
        mocks.dispatch.mockRejectedValueOnce(keyRefused)
        await expect(runAccountTool(owner, 'read', 4, 'list_brain_skills', {})).rejects.toBe(keyRefused)
    })

    it('reads the trigger URLs out for a read key, as for a read only key of the workspace', async () => {
        mocks.dispatch.mockResolvedValue({ triggers: [{ id: 't1', url: 'https://app.test/t/secret' }] })
        await expect(runAccountTool(owner, 'read', 4, 'list_triggers', {})).resolves.toEqual({ triggers: [{ id: 't1', url: null }] })
        await expect(runAccountTool(owner, 'write', 4, 'list_triggers', {})).resolves.toEqual({ triggers: [{ id: 't1', url: 'https://app.test/t/secret' }] })
    })
})
