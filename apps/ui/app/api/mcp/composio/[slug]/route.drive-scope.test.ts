// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { actingAs, context, pinnedAccountOf, request, resetComposioRoute, WORKSPACE_ID } from './route.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DriveFolderScope } from '@rerun/contracts'
import { loadManifest } from '@/app/api/_services/services.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { composioUserId, composioVaultOwnUserId, executeTool, listToolkitTools } from '@/lib/composio/client'
import { DRIVE_TOOL_RULES } from '@/lib/composio/drive-scope.googledrive'
import DRIVE_TOOL_PARAMETERS from '@/lib/composio/drive-scope.tools.json'
import type { EngineConnection } from '@/lib/engine/types'
import { getVaultItem } from '@/lib/engine/vault-client'
import { serviceManifestSchema } from '@/lib/services/manifest'
import { driveScopeOfAccount, readVaultDriveScope } from '@/lib/vault/drive-scope'
import { POST } from './route'

vi.mock('@/lib/vault/drive-scope', () => ({ readVaultDriveScope: vi.fn(), driveScopeOfAccount: vi.fn() }))

const ALLOWED_TOOLS = Object.keys(DRIVE_TOOL_PARAMETERS)

const drive = serviceManifestSchema.parse({
    slug: 'google-drive',
    name: 'Google Drive',
    authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'googledrive', authConfigId: 'ac_1', allowedTools: ALLOWED_TOOLS } }],
})

const entry = { id: 'item-1', kind: 'service', slug: 'google-drive', name: 'Google Drive', status: 'active', agentIds: ['engine-own'], sharedWithAll: false, composio: { toolkit: 'googledrive', serverName: 'google-drive', connectedAccountId: pinnedAccountOf(composioVaultOwnUserId(WORKSPACE_ID, 'item-1')) }, config: {}, mcpServers: [], skills: [], envKeys: [], tokens: [], createdBy: null, createdAt: '', updatedAt: '' }

// My Drive: X (chosen) holds Sub, which holds the report; Y holds the payroll; a shortcut in X points at the payroll.
const FILES: Record<string, { parents: string[]; mimeType?: string; shortcutDetails?: { targetId: string } }> = {
    root: { parents: [] },
    X: { parents: ['root'] },
    Sub: { parents: ['X'] },
    report: { parents: ['Sub'] },
    Y: { parents: ['root'] },
    payroll: { parents: ['Y'] },
    shortcut: { parents: ['X'], mimeType: 'application/vnd.google-apps.shortcut', shortcutDetails: { targetId: 'payroll' } },
}

const SCOPE: DriveFolderScope = [{ folderId: 'X', path: [{ id: 'X', name: 'AI Marketing OS' }] }]

const call = (name: string, args: Record<string, unknown>) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
const send = async (name: string, args: Record<string, unknown>) => (await (await POST(request(call(name, args), { 'x-rerun-vault-item': 'item-1' }), context('google-drive'))).json()).result
const errorOf = (result: { isError?: boolean; content: { text: string }[] }) => (result.isError ? (JSON.parse(result.content[0].text).error as string) : null)
const calledTools = () => vi.mocked(executeTool).mock.calls.map(([, tool]) => tool)

beforeEach(() => {
    resetComposioRoute()
    vi.mocked(loadManifest).mockResolvedValue(drive)
    vi.mocked(getWorkspaceConnection).mockResolvedValue({ baseUrl: 'https://engine.test', apiKey: null } as EngineConnection)
    vi.mocked(getVaultItem).mockResolvedValue(entry as never)
    vi.mocked(readVaultDriveScope).mockResolvedValue(SCOPE)
    vi.mocked(driveScopeOfAccount).mockResolvedValue(null)
    vi.mocked(executeTool).mockImplementation(async (_project, tool, _user, args) => {
        if (tool === 'GOOGLEDRIVE_GET_FILE_METADATA') {
            const file = FILES[args.fileId as string]
            return file ? { successful: true, data: { id: args.fileId, ...file }, error: null } : { successful: false, data: null, error: 'File not found: 404' }
        }
        if (tool === 'GOOGLEDRIVE_FIND_FILE') return { successful: true, data: { files: [{ id: 'report', name: 'Report' }, { id: 'payroll', name: 'Payroll', parents: ['Y'] }, { id: 'Sub', name: 'Sub', parents: ['X'] }], nextPageToken: 'next' }, error: null }
        return { successful: true, data: { id: 'done' }, error: null }
    })
})

describe('POST /api/mcp/composio/[slug]: a Google Drive account held to some folders (RER-1616)', () => {
    it('reads and changes what sits in the folder and under it', async () => {
        expect(errorOf(await send('GOOGLEDRIVE_DOWNLOAD_FILE', { fileId: 'report' }))).toBeNull()
        expect(errorOf(await send('GOOGLEDRIVE_EDIT_FILE', { file_id: 'report', content: 'v2' }))).toBeNull()
        expect(errorOf(await send('GOOGLEDRIVE_CREATE_FOLDER', { name: 'Q1', parent_id: 'Sub' }))).toBeNull()
        expect(errorOf(await send('GOOGLEDRIVE_MOVE_FILE', { file_id: 'report', add_parents: 'X', remove_parents: 'Sub' }))).toBeNull()
        expect(executeTool).toHaveBeenCalledWith('rerun', 'GOOGLEDRIVE_EDIT_FILE', actingAs(composioVaultOwnUserId(WORKSPACE_ID, 'item-1')), { file_id: 'report', content: 'v2' })
    })

    it.each([
        ['a read', 'GOOGLEDRIVE_DOWNLOAD_FILE', { fileId: 'payroll' }],
        ['an edit', 'GOOGLEDRIVE_EDIT_FILE', { file_id: 'payroll', content: 'x' }],
        ['a share', 'GOOGLEDRIVE_CREATE_PERMISSION', { file_id: 'Y', type: 'anyone', role: 'reader' }],
        ['a file written outside', 'GOOGLEDRIVE_CREATE_FILE_FROM_TEXT', { file_name: 'a.txt', text_content: 'a', parent_id: 'Y' }],
        ['a move out of the folder', 'GOOGLEDRIVE_MOVE_FILE', { file_id: 'report', add_parents: 'Y' }],
        ['a copy out of the folder', 'GOOGLEDRIVE_COPY_FILE_ADVANCED', { fileId: 'report', parents: ['Y'] }],
        ['a copy of a file outside', 'GOOGLEDRIVE_COPY_FILE_ADVANCED', { fileId: 'payroll', parents: ['X'] }],
        ['a shortcut to a file outside', 'GOOGLEDRIVE_DOWNLOAD_FILE', { fileId: 'shortcut' }],
        ['a file Google does not know', 'GOOGLEDRIVE_GET_FILE_METADATA', { fileId: 'nowhere' }],
        ['My Drive itself', 'GOOGLEDRIVE_CREATE_FOLDER', { name: 'New', parent_id: 'root' }],
    ])('refuses %s before Google Drive is called', async (_what, tool, args) => {
        const error = errorOf(await send(tool, args))
        expect(error).toContain('outside the folders this Google Drive account is limited to')
        expect(error).toContain('"AI Marketing OS" (id X)')
        expect(calledTools().filter(called => called !== 'GOOGLEDRIVE_GET_FILE_METADATA')).toEqual([])
    })

    it('refuses a call on a file that names none, whatever the parameter became', async () => {
        for (const [tool, args] of [
            ['GOOGLEDRIVE_DOWNLOAD_FILE', { file_id: 'payroll' }],
            ['GOOGLEDRIVE_EDIT_FILE', { fileId: 'payroll', content: 'x' }],
            ['GOOGLEDRIVE_COPY_FILE_ADVANCED', { parents: ['X'] }],
            ['GOOGLEDRIVE_MOVE_FILE', { add_parents: 'X' }],
        ] as const) expect(errorOf(await send(tool, args))).toContain('needs the id of the file')
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('refuses a file Google reports missing through its status alone', async () => {
        vi.mocked(executeTool).mockResolvedValue({ successful: false, data: { status_code: 404 }, error: null })
        expect(errorOf(await send('GOOGLEDRIVE_DOWNLOAD_FILE', { fileId: 'nowhere' }))).toContain('outside the folders')
    })

    it('holds a coworker calling the account of a migrated entry without the Vault, to the same folders', async () => {
        vi.mocked(driveScopeOfAccount).mockResolvedValue(SCOPE)
        const result = (await (await POST(request(call('GOOGLEDRIVE_DOWNLOAD_FILE', { fileId: 'payroll' })), context('google-drive'))).json()).result
        expect(errorOf(result)).toContain('outside the folders')
        expect(driveScopeOfAccount).toHaveBeenCalledWith(expect.anything(), WORKSPACE_ID, composioUserId('agent-own'), 'googledrive')
        expect(calledTools()).not.toContain('GOOGLEDRIVE_DOWNLOAD_FILE')

        vi.mocked(driveScopeOfAccount).mockRejectedValue(new Error('engine down'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(errorOf((await (await POST(request(call('GOOGLEDRIVE_DOWNLOAD_FILE', { fileId: 'report' })), context('google-drive'))).json()).result)).toContain('temporarily unavailable')
    })

    it('refuses a write that names no folder, which would land in My Drive', async () => {
        for (const [tool, args] of [
            ['GOOGLEDRIVE_CREATE_FILE_FROM_TEXT', { file_name: 'a.txt', text_content: 'a' }],
            ['GOOGLEDRIVE_UPLOAD_FROM_URL', { source_url: 'https://x.test/a.pdf', name: 'a.pdf' }],
            ['GOOGLEDRIVE_MOVE_FILE', { file_id: 'report', remove_parents: 'Sub' }],
            ['GOOGLEDRIVE_UPDATE_FILE_PUT', { fileId: 'report', remove_parents: 'Sub' }],
        ] as const) expect(errorOf(await send(tool, args))).toContain('Give the id of one of those folders')
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('keeps out of a search whatever lies outside the folder, and bounds its page', async () => {
        const result = await send('GOOGLEDRIVE_FIND_FILE', { q: "name contains 'r'", pageSize: 1000 })
        expect(result.structuredContent).toEqual({ files: [{ id: 'report', name: 'Report' }, { id: 'Sub', name: 'Sub', parents: ['X'] }], nextPageToken: 'next' })
        expect(JSON.parse(result.content[0].text).files.map((file: { id: string }) => file.id)).toEqual(['report', 'Sub'])
        expect(vi.mocked(executeTool).mock.calls.find(([, tool]) => tool === 'GOOGLEDRIVE_FIND_FILE')?.[3]).toEqual({ q: "name contains 'r'", pageSize: 100 })
    })

    it('asks a search for what places each file, so it is not looked up again', async () => {
        await send('GOOGLEDRIVE_FIND_FILE', { q: 'x', fields: 'nextPageToken,files(id,name,parents)' })
        expect(vi.mocked(executeTool).mock.calls.find(([, tool]) => tool === 'GOOGLEDRIVE_FIND_FILE')?.[3].fields).toBe('nextPageToken,files(id,name,parents,mimeType,shortcutDetails)')
    })

    it('refuses the shared drives and a tool it has no rule for', async () => {
        expect(errorOf(await send('GOOGLEDRIVE_LIST_SHARED_DRIVES', {}))).toContain('not available on a Google Drive account limited to some folders')
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('refuses every call when the scope cannot be read, rather than open the whole Drive', async () => {
        vi.mocked(readVaultDriveScope).mockRejectedValue(new Error('database down'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(errorOf(await send('GOOGLEDRIVE_DOWNLOAD_FILE', { fileId: 'report' }))).toContain('temporarily unavailable')
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('leaves an account of the whole Drive as it was', async () => {
        vi.mocked(readVaultDriveScope).mockResolvedValue(null)
        expect(errorOf(await send('GOOGLEDRIVE_DOWNLOAD_FILE', { fileId: 'payroll' }))).toBeNull()
        expect((await send('GOOGLEDRIVE_FIND_FILE', { q: 'x', pageSize: 1000 })).structuredContent.files).toHaveLength(3)
        expect(calledTools()).toEqual(['GOOGLEDRIVE_DOWNLOAD_FILE', 'GOOGLEDRIVE_FIND_FILE'])
    })

    it('tells the coworker, with every tool, which folders it may reach', async () => {
        vi.mocked(listToolkitTools).mockResolvedValue([{ slug: 'GOOGLEDRIVE_FIND_FILE', name: 'Find', description: 'Find files.', inputParameters: {} }])
        const body = await (await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { 'x-rerun-vault-item': 'item-1' }), context('google-drive'))).json()
        expect(body.result.tools[0].description).toBe('Find files. This Google Drive account is limited to the folders "AI Marketing OS" (id X) and everything under them: anything else is refused.')
    })

    // Every tool the catalog lets through has a rule, and the rule reads parameters Composio really takes.
    it('has a rule for every tool of the app, on parameters Composio knows', () => {
        expect(Object.keys(DRIVE_TOOL_RULES).sort()).toEqual([...ALLOWED_TOOLS].sort())
        const read = { fileId: 'f', file_id: 'f', parent_id: 'p', folder_to_upload_to: 'p', parent_folder_id: 'p', add_parents: 'p', remove_parents: 'p', parents: ['p'] }
        for (const [tool, rule] of Object.entries(DRIVE_TOOL_RULES)) {
            if (rule.kind !== 'targets') continue
            const known = new Set((DRIVE_TOOL_PARAMETERS as Record<string, string[]>)[tool])
            const used = Object.keys(read).filter(key => {
                const targets = rule.targets({ [key]: read[key as keyof typeof read] })
                return targets.files.length + targets.into.length > 0
            })
            expect(used.length, tool).toBeGreaterThan(0)
            for (const key of used) expect(known.has(key), `${tool}.${key}`).toBe(true)
        }
    })
})
