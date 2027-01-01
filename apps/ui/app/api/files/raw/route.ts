import { readFromFolder } from '@/app/api/files/_lib/folder-routes'
import { readPublishedThumbnail } from '@/app/api/files/_lib/published-thumbnail'
import { THUMBNAIL_SCOPE } from '@/lib/published/thumbnail-path'
import { withQueryWorkspace } from '@/lib/workspace/query-workspace'

async function read(req: Request) {
    const url = new URL(req.url)
    return url.searchParams.get('scope') === THUMBNAIL_SCOPE ? readPublishedThumbnail(url) : readFromFolder(req, url)
}

export const GET = withQueryWorkspace(read)
