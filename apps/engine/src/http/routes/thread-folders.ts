import { createThreadFolderSchema, fileConversationSchema, renameThreadFolderSchema } from '@rerun/contracts'
import { Hono, type Context } from 'hono'
import { agentExists } from '../../agents/loader.js'
import { createThreadFolder, deleteThreadFolder, fileConversation, listThreadFolders, renameThreadFolder, type FolderOwner } from '../../db/repos/thread-folders.js'

// `?owner=` names the member whose folders these are; without it, those every member shares.
const ownerOf = (c: Context): FolderOwner => c.req.query('owner') || null

const AGENT_NOT_FOUND = { error: 'agent not found' } as const
const FOLDER_NOT_FOUND = { error: 'folder not found', code: 'folder_not_found' } as const

export const threadFolderRoutes = new Hono()

threadFolderRoutes.get('/', async c => {
    const agentId = c.req.param('id')!
    if (!agentExists(agentId)) return c.json(AGENT_NOT_FOUND, 404)
    return c.json({ folders: await listThreadFolders(agentId, ownerOf(c)) })
})

threadFolderRoutes.post('/', async c => {
    const agentId = c.req.param('id')!
    if (!agentExists(agentId)) return c.json(AGENT_NOT_FOUND, 404)
    const body = createThreadFolderSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'invalid folder' }, 400)
    const created = await createThreadFolder(agentId, ownerOf(c), body.data.name, body.data.parentId)
    if (created.ok) return c.json(created.folder, 201)
    return created.reason === 'too_deep' ? c.json({ error: 'a sub-folder holds no folder', code: 'folder_too_deep' }, 400) : c.json(FOLDER_NOT_FOUND, 404)
})

threadFolderRoutes.patch('/:fid', async c => {
    const agentId = c.req.param('id')!
    if (!agentExists(agentId)) return c.json(AGENT_NOT_FOUND, 404)
    const body = renameThreadFolderSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'invalid folder name' }, 400)
    if (!(await renameThreadFolder(agentId, ownerOf(c), c.req.param('fid'), body.data.name))) return c.json(FOLDER_NOT_FOUND, 404)
    return c.body(null, 204)
})

threadFolderRoutes.delete('/:fid', async c => {
    const agentId = c.req.param('id')!
    if (!agentExists(agentId)) return c.json(AGENT_NOT_FOUND, 404)
    if (!(await deleteThreadFolder(agentId, ownerOf(c), c.req.param('fid')))) return c.json(FOLDER_NOT_FOUND, 404)
    return c.body(null, 204)
})

// Mounted under `/agents/:id/sessions/:sid/folder`.
export const sessionFolderRoutes = new Hono()

sessionFolderRoutes.put('/', async c => {
    const agentId = c.req.param('id')!
    if (!agentExists(agentId)) return c.json(AGENT_NOT_FOUND, 404)
    const body = fileConversationSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'invalid folder' }, 400)
    const filed = await fileConversation(agentId, ownerOf(c), c.req.param('sid')!, body.data.folderId)
    if (filed === 'session_not_found') return c.json({ error: 'session not found' }, 404)
    if (filed === 'folder_not_found') return c.json(FOLDER_NOT_FOUND, 404)
    return c.body(null, 204)
})
