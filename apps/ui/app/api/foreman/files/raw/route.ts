import { readFromFolder } from '@/app/api/files/_lib/folder-routes'
import { invalidDir } from '@/lib/files/path-guards'
import { chiefOfStaffFolderUrl } from '@/lib/foreman/files'
import { withQueryWorkspace } from '@/lib/workspace/query-workspace'

async function read(req: Request) {
    const folder = chiefOfStaffFolderUrl(new URL(req.url))
    if (folder instanceof Response) return folder
    const path = folder.searchParams.get('path') ?? ''
    if (!path || invalidDir(path)) return Response.json({ error: 'Invalid path' }, { status: 400 })
    return readFromFolder(req, folder)
}

export const GET = withQueryWorkspace(read)
