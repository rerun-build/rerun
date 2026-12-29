import { readFromFolder } from '@/app/api/files/_lib/folder-routes'
import { withQueryWorkspace } from '@/lib/workspace/query-workspace'

async function read(req: Request) {
    return readFromFolder(req, new URL(req.url))
}

export const GET = withQueryWorkspace(read)
