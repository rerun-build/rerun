// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { context, pinnedAccountOf, request, resetComposioRoute, WORKSPACE_ID } from './route.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DriveFolderScope } from '@rerun/contracts'
import { loadManifest } from '@/app/api/_services/services.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { composioVaultOwnUserId, executeTool, listToolkitTools } from '@/lib/composio/client'
import { ONEDRIVE_TOOL_RULES } from '@/lib/composio/drive-scope.onedrive'
import ONEDRIVE_TOOL_PARAMETERS from '@/lib/composio/drive-scope.onedrive.tools.json'
import type { EngineConnection } from '@/lib/engine/types'
import { getVaultItem } from '@/lib/engine/vault-client'
import { serviceManifestSchema } from '@/lib/services/manifest'
import { driveScopeOfAccount, readVaultDriveScope } from '@/lib/vault/drive-scope'
import { POST } from './route'

vi.mock('@/lib/vault/drive-scope', () => ({ readVaultDriveScope: vi.fn(), driveScopeOfAccount: vi.fn() }))

const ALLOWED_TOOLS = Object.keys(ONEDRIVE_TOOL_PARAMETERS)

const onedrive = serviceManifestSchema.parse({
    slug: 'onedrive',
    name: 'OneDrive',
    authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'one_drive', authConfigId: 'ac_1', allowedTools: ALLOWED_TOOLS } }],
})

const entry = { id: 'item-1', kind: 'service', slug: 'onedrive', name: 'OneDrive', status: 'active', agentIds: ['engine-own'], sharedWithAll: false, composio: { toolkit: 'one_drive', serverName: 'onedrive', connectedAccountId: pinnedAccountOf(composioVaultOwnUserId(WORKSPACE_ID, 'item-1')) }, config: {}, mcpServers: [], skills: [], envKeys: [], tokens: [], createdBy: null, createdAt: '', updatedAt: '' }

// My files: X (chosen) holds Sub, which holds the report; Y holds the payroll; in X, a shortcut to a file
// shared from another drive, which is the payroll.
const under = (id: string, path: string) => ({ id, driveId: 'me-drive', path: `/drive/root:${path}` })
const ITEMS: Record<string, Record<string, unknown>> = {
    'root!0': { id: 'root!0', name: 'root', root: {}, folder: { childCount: 2 } },
    'X!1': { id: 'X!1', name: 'AI Marketing OS', folder: { childCount: 1 }, parentReference: under('root!0', '') },
    'Sub!2': { id: 'Sub!2', name: 'Sub', folder: { childCount: 1 }, parentReference: under('X!1', '/AI%20Marketing%20OS') },
    'report!3': { id: 'report!3', name: 'report.docx', file: {}, parentReference: under('Sub!2', '/AI%20Marketing%20OS/Sub') },
    'Y!4': { id: 'Y!4', name: 'Y', folder: { childCount: 1 }, parentReference: under('root!0', '') },
    'payroll!5': { id: 'payroll!5', name: 'payroll.xlsx', file: {}, parentReference: under('Y!4', '/Y') },
    'link!6': { id: 'link!6', name: 'payroll.xlsx', parentReference: under('X!1', '/AI%20Marketing%20OS'), remoteItem: { id: 'payroll!5', parentReference: { driveId: 'other-drive' } } },
}
const BY_PATH: Record<string, string> = { 'AI Marketing OS': 'X!1', 'AI Marketing OS/Sub': 'Sub!2', Y: 'Y!4' }

const SCOPE: DriveFolderScope = [{ folderId: 'X!1', path: [{ id: 'X!1', name: 'AI Marketing OS' }] }]

const call = (name: string, args: Record<string, unknown>) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
const send = async (name: string, args: Record<string, unknown>) => (await (await POST(request(call(name, args), { 'x-rerun-vault-item': 'item-1' }), context('onedrive'))).json()).result
const errorOf = (result: { isError?: boolean; content: { text: string }[] }) => (result.isError ? (JSON.parse(result.content[0].text).error as string) : null)
const calledTools = () => vi.mocked(executeTool).mock.calls.map(([, tool]) => tool)
const LOOKUPS = ['ONE_DRIVE_GET_ITEM', 'ONE_DRIVE_GET_ITEM_BY_PATH']
const argsOf = (tool: string) => vi.mocked(executeTool).mock.calls.filter(([, called]) => called === tool).at(-1)?.[3]
const notFound = { successful: false, data: null, error: 'itemNotFound: 404' }

beforeEach(() => {
    resetComposioRoute()
    vi.mocked(loadManifest).mockResolvedValue(onedrive)
    vi.mocked(getWorkspaceConnection).mockResolvedValue({ baseUrl: 'https://engine.test', apiKey: null } as EngineConnection)
    vi.mocked(getVaultItem).mockResolvedValue(entry as never)
    vi.mocked(readVaultDriveScope).mockResolvedValue(SCOPE)
    vi.mocked(driveScopeOfAccount).mockResolvedValue(null)
    vi.mocked(executeTool).mockImplementation(async (_project, tool, _user, args) => {
        if (tool === 'ONE_DRIVE_GET_ITEM') {
            const item = ITEMS[args.item_id as string]
            return item ? { successful: true, data: item, error: null } : notFound
        }
        if (tool === 'ONE_DRIVE_GET_ITEM_BY_PATH') {
            const id = BY_PATH[args.item_path as string]
            return id ? { successful: true, data: ITEMS[id], error: null } : notFound
        }
        if (tool === 'ONE_DRIVE_SEARCH_ITEMS') return { successful: true, data: { value: [ITEMS['report!3'], ITEMS['payroll!5'], ITEMS['Sub!2'], ITEMS['link!6']], next_page_token: 'next' }, error: null }
        if (tool === 'ONE_DRIVE_LIST_FOLDER_CHILDREN') return { successful: true, data: { value: [ITEMS['X!1'], ITEMS['Y!4']] }, error: null }
        return { successful: true, data: { id: 'done' }, error: null }
    })
})

describe('POST /api/mcp/composio/[slug]: a OneDrive account held to some folders (RER-1800)', () => {
    it('reads and changes what sits in the folder and under it', async () => {
        expect(errorOf(await send('ONE_DRIVE_DOWNLOAD_FILE', { item_id: 'report!3', file_name: 'r.docx' }))).toBeNull()
        expect(errorOf(await send('ONE_DRIVE_UPDATE_FILE_CONTENT', { item_id: 'report!3', user_id: 'me' }))).toBeNull()
        expect(errorOf(await send('ONE_DRIVE_MOVE_ITEM', { itemId: 'report!3', parentReference: { id: 'X!1' } }))).toBeNull()
        expect(errorOf(await send('ONE_DRIVE_COPY_ITEM', { item_id: 'report!3', name: 'copy.docx' }))).toBeNull()
        expect(errorOf(await send('ONE_DRIVE_DELETE_ITEM', { item_id: 'Sub!2' }))).toBeNull()
        expect(calledTools().filter(tool => !LOOKUPS.includes(tool))).toEqual(['ONE_DRIVE_DOWNLOAD_FILE', 'ONE_DRIVE_UPDATE_FILE_CONTENT', 'ONE_DRIVE_MOVE_ITEM', 'ONE_DRIVE_COPY_ITEM', 'ONE_DRIVE_DELETE_ITEM'])
    })

    it('writes into a folder given by id or by path, handed to OneDrive as its path', async () => {
        expect(errorOf(await send('ONE_DRIVE_ONEDRIVE_CREATE_FOLDER', { name: 'Q1', parent_folder: 'Sub!2' }))).toBeNull()
        expect(argsOf('ONE_DRIVE_ONEDRIVE_CREATE_FOLDER')).toEqual({ name: 'Q1', parent_folder: '/AI Marketing OS/Sub' })
        expect(errorOf(await send('ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE', { name: 'a.txt', content: 'a', folder: '/AI Marketing OS' }))).toBeNull()
        expect(argsOf('ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE')).toEqual({ name: 'a.txt', content: 'a', folder: '/AI Marketing OS' })
        expect(errorOf(await send('ONE_DRIVE_ONEDRIVE_UPLOAD_FILE', { source_url: 'https://x.test/a.pdf', folder: 'X!1' }))).toBeNull()
        expect(argsOf('ONE_DRIVE_ONEDRIVE_UPLOAD_FILE')).toEqual({ source_url: 'https://x.test/a.pdf', folder: '/AI Marketing OS' })
    })

    it.each([
        ['a read', 'ONE_DRIVE_DOWNLOAD_FILE', { item_id: 'payroll!5', file_name: 'p.xlsx' }],
        ['a share', 'ONE_DRIVE_CREATE_LINK', { item_id: 'Y!4', type: 'view', scope: 'anonymous' }],
        ['an invitation', 'ONE_DRIVE_INVITE_USER_TO_ITEM', { item_id: 'payroll!5', recipients: [{ email: 'a@b.test' }], roles: ['read'] }],
        ['a move out of the folder', 'ONE_DRIVE_MOVE_ITEM', { itemId: 'report!3', parentReference: { id: 'Y!4' } }],
        ['a move by renaming its parent', 'ONE_DRIVE_UPDATE_DRIVE_ITEM_METADATA', { item_id: 'report!3', parent_reference_id: 'Y!4' }],
        ['a copy out of the folder', 'ONE_DRIVE_COPY_ITEM', { item_id: 'report!3', parent_reference: { id: 'Y!4' } }],
        ['a copy of a file outside', 'ONE_DRIVE_COPY_ITEM', { item_id: 'payroll!5', parent_reference: { id: 'X!1' } }],
        ['a shortcut to a file shared from elsewhere', 'ONE_DRIVE_DOWNLOAD_FILE', { item_id: 'link!6', file_name: 'p.xlsx' }],
        ['an item OneDrive does not know', 'ONE_DRIVE_GET_ITEM', { item_id: 'nowhere' }],
        ['a file written outside, by path', 'ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE', { name: 'a.txt', content: 'a', folder: '/Y' }],
        ['an upload outside, by id', 'ONE_DRIVE_ONEDRIVE_UPLOAD_FILE', { source_url: 'https://x.test/a.pdf', folder: 'Y!4' }],
    ])('refuses %s before OneDrive is called', async (_what, tool, args) => {
        const error = errorOf(await send(tool, args))
        expect(error).toContain('outside the folders this OneDrive account is limited to')
        expect(error).toContain('"AI Marketing OS" (id X!1)')
        expect(calledTools().filter(called => !LOOKUPS.includes(called))).toEqual([])
    })

    it('refuses a call on another drive than the account’s own', async () => {
        for (const [tool, args] of [
            ['ONE_DRIVE_DOWNLOAD_FILE', { item_id: 'report!3', file_name: 'r.docx', site_id: 'contoso.sharepoint.com,1,2' }],
            ['ONE_DRIVE_GET_ITEM', { item_id: 'report!3', group_id: 'g1' }],
            ['ONE_DRIVE_ONEDRIVE_UPLOAD_FILE', { source_url: 'https://x.test/a.pdf', folder: 'X!1', user_id: 'someone@contoso.test' }],
            ['ONE_DRIVE_SEARCH_ITEMS', { q: 'payroll', site_id: 's1' }],
        ] as const) expect(errorOf(await send(tool, args))).toContain("a call on a site, a group or another person's drive is refused")
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('refuses a file named by its path, and a call that names none', async () => {
        for (const [tool, args] of [
            ['ONE_DRIVE_DOWNLOAD_ITEM_AS_FORMAT', { path_and_filename: 'Y/payroll.xlsx', format: 'pdf', file_name: 'p.pdf' }],
            ['ONE_DRIVE_DOWNLOAD_ITEM_AS_FORMAT', { item_id: 'report!3', path_and_filename: 'Y/payroll.xlsx', format: 'pdf', file_name: 'p.pdf' }],
            ['ONE_DRIVE_GET_ITEM_PERMISSIONS', { item_path: ':/Y/payroll.xlsx:/' }],
            ['ONE_DRIVE_DOWNLOAD_FILE', { file_id: 'report!3', file_name: 'r.docx' }],
            ['ONE_DRIVE_MOVE_ITEM', { parentReference: { id: 'X!1' } }],
        ] as const) expect(errorOf(await send(tool, args))).toContain('needs the id of the file')
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('refuses a write to the top of the drive, or to a folder that does not exist yet', async () => {
        for (const [tool, args] of [
            ['ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE', { name: 'a.txt', content: 'a' }],
            ['ONE_DRIVE_ONEDRIVE_CREATE_FOLDER', { name: 'New', parent_folder: '/' }],
            ['ONE_DRIVE_ONEDRIVE_UPLOAD_FILE', { source_url: 'https://x.test/a.pdf', folder: '/AI Marketing OS/New' }],
            ['ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE', { name: 'a.txt', content: 'a', folder: 'AI Marketing OS' }],
            ['ONE_DRIVE_ONEDRIVE_CREATE_FOLDER', { name: 'New', parent_folder: 'root!0' }],
            ['ONE_DRIVE_MOVE_ITEM', { itemId: 'report!3' }],
            ['ONE_DRIVE_MOVE_ITEM', { itemId: 'report!3', parentReference: { driveId: 'other-drive' } }],
            ['ONE_DRIVE_COPY_ITEM', { item_id: 'report!3', parent_reference: { driveId: 'other-drive' } }],
            ['ONE_DRIVE_UPDATE_DRIVE_ITEM_METADATA', { item_id: 'report!3', parent_reference_drive_id: 'other-drive' }],
        ] as const) expect(errorOf(await send(tool, args))).toContain('Give the id of one of those folders')
        expect(calledTools().filter(called => !LOOKUPS.includes(called))).toEqual([])
    })

    it('refuses a name that would climb out of the folder it is written into', async () => {
        for (const [tool, args] of [
            ['ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE', { name: '../Y/a.txt', content: 'a', folder: 'X!1' }],
            ['ONE_DRIVE_ONEDRIVE_UPLOAD_FILE', { source_url: 'https://x.test/a.pdf', file_name: 'a\\b.pdf', folder: 'X!1' }],
            ['ONE_DRIVE_ONEDRIVE_CREATE_FOLDER', { folder_name: 'Sub/New', parent_folder: 'X!1' }],
        ] as const) expect(errorOf(await send(tool, args))).toContain('cannot hold / or')
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('keeps out of a search what lies outside the folder, and bounds its page to the account’s own tree', async () => {
        const result = await send('ONE_DRIVE_SEARCH_ITEMS', { q: 'report', top: 1000, search_scope: 'drive' })
        expect(result.structuredContent.value.map((item: { id: string }) => item.id)).toEqual(['report!3', 'Sub!2'])
        expect(result.structuredContent.next_page_token).toBe('next')
        expect(argsOf('ONE_DRIVE_SEARCH_ITEMS')).toEqual({ q: 'report', top: 100, search_scope: 'root' })
    })

    it('asks a search for what places each item, so it is not looked up again', async () => {
        await send('ONE_DRIVE_SEARCH_ITEMS', { q: 'x', select: 'id,name' })
        expect(argsOf('ONE_DRIVE_SEARCH_ITEMS')?.select).toBe('id,name,parentReference,remoteItem')
        await send('ONE_DRIVE_LIST_FOLDER_CHILDREN', { folder_path: '/', select: ['id'] })
        expect(argsOf('ONE_DRIVE_LIST_FOLDER_CHILDREN')?.select).toEqual(['id', 'parentReference', 'remoteItem'])
    })

    it('lists, from the top of the drive, only the folders chosen there, and reads by path only within them', async () => {
        expect((await send('ONE_DRIVE_LIST_FOLDER_CHILDREN', { folder_path: '/' })).structuredContent.value.map((item: { id: string }) => item.id)).toEqual(['X!1'])
        expect((await send('ONE_DRIVE_GET_ITEM_BY_PATH', { item_path: 'Y' })).structuredContent).toEqual({})
        expect((await send('ONE_DRIVE_GET_ITEM_BY_PATH', { item_path: 'AI Marketing OS/Sub' })).structuredContent.id).toBe('Sub!2')
    })

    it('refuses what reaches past the folders by nature', async () => {
        for (const tool of ['ONE_DRIVE_GET_ROOT', 'ONE_DRIVE_LIST_DRIVES', 'ONE_DRIVE_GET_DRIVE_ITEM_BY_SHARING_URL', 'ONE_DRIVE_LIST_ONEDRIVE_SHARED_ITEMS', 'ONE_DRIVE_RESTORE_DRIVE_ITEM']) {
            expect(errorOf(await send(tool, { item_id: 'report!3' })), tool).toContain('not available on a OneDrive account limited to some folders')
        }
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('refuses every call when the scope cannot be read, rather than open the whole drive', async () => {
        vi.mocked(readVaultDriveScope).mockRejectedValue(new Error('database down'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(errorOf(await send('ONE_DRIVE_DOWNLOAD_FILE', { item_id: 'report!3', file_name: 'r.docx' }))).toContain('temporarily unavailable')
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('leaves an account of the whole drive as it was', async () => {
        vi.mocked(readVaultDriveScope).mockResolvedValue(null)
        expect(errorOf(await send('ONE_DRIVE_DOWNLOAD_FILE', { item_id: 'payroll!5', file_name: 'p.xlsx' }))).toBeNull()
        expect(errorOf(await send('ONE_DRIVE_GET_ROOT', {}))).toBeNull()
        expect((await send('ONE_DRIVE_SEARCH_ITEMS', { q: 'x', top: 1000 })).structuredContent.value).toHaveLength(4)
        expect(calledTools()).toEqual(['ONE_DRIVE_DOWNLOAD_FILE', 'ONE_DRIVE_GET_ROOT', 'ONE_DRIVE_SEARCH_ITEMS'])
    })

    it('tells the coworker, with every tool, which folders it may reach', async () => {
        vi.mocked(listToolkitTools).mockResolvedValue([{ slug: 'ONE_DRIVE_SEARCH_ITEMS', name: 'Search', description: 'Search items.', inputParameters: {} }])
        const body = await (await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { 'x-rerun-vault-item': 'item-1' }), context('onedrive'))).json()
        expect(body.result.tools[0].description).toBe('Search items. This OneDrive account is limited to the folders "AI Marketing OS" (id X!1) and everything under them: anything else is refused.')
    })

    // Every tool the catalog lets through has a rule, and the rule reads parameters Composio really takes.
    it('has a rule for every tool of the app, on parameters Composio knows', () => {
        expect(Object.keys(ONEDRIVE_TOOL_RULES).sort()).toEqual([...ALLOWED_TOOLS].sort())
        const read: Record<string, unknown> = { item_id: 'f', itemId: 'f', parentReference: { id: 'p' }, parent_reference: { id: 'p' }, parent_reference_id: 'p' }
        for (const [tool, rule] of Object.entries(ONEDRIVE_TOOL_RULES)) {
            const known = new Set((ONEDRIVE_TOOL_PARAMETERS as Record<string, string[]>)[tool])
            if (rule.kind === 'placed') expect(known.has(rule.key), `${tool}.${rule.key}`).toBe(true)
            if (rule.kind !== 'targets') continue
            const used = Object.keys(read).filter(key => {
                const targets = rule.targets({ [key]: read[key] })
                return targets.files.length + targets.into.length > 0
            })
            expect(used.length, tool).toBeGreaterThan(0)
            for (const key of used) expect(known.has(key), `${tool}.${key}`).toBe(true)
        }
    })
})
