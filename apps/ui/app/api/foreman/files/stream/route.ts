import { uploadToFolder } from '@/app/api/files/_lib/folder-routes'
import { sessionOriginRefusal } from '@/lib/auth/session-origin'
import { chiefOfStaffFolderUrl } from '@/lib/foreman/files'
import { withQueryWorkspace } from '@/lib/workspace/query-workspace'

export const runtime = 'nodejs'

async function upload(req: Request) {
    const refused = sessionOriginRefusal(req)
    if (refused) return refused
    const folder = chiefOfStaffFolderUrl(new URL(req.url))
    return folder instanceof Response ? folder : uploadToFolder(req, folder)
}

export const POST = withQueryWorkspace(upload)
