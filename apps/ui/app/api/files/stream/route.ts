import { uploadToFolder } from '@/app/api/files/_lib/folder-routes'
import { sessionOriginRefusal } from '@/lib/auth/session-origin'
import { withQueryWorkspace } from '@/lib/workspace/query-workspace'

export const runtime = 'nodejs'

async function upload(req: Request) {
    return sessionOriginRefusal(req) ?? uploadToFolder(req, new URL(req.url))
}

export const POST = withQueryWorkspace(upload)
