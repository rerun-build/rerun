import { listWorkspacePublishedAction } from '@/app/api/_actions/publish.actions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { withThumbnailOrigin } from '@/lib/published/thumbnail-path'
import { requestOrigin } from '@/lib/request-host'
import { mobileApi, publishedLinkSchema } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// What the workspace's coworkers published, as the Brain's Published lists it.
export const GET = apiRoute(mobileApi.listBrainPublished, { auth: 'member' }, async ({ req }) => {
    const origin = requestOrigin(req.headers)
    return { links: (await listWorkspacePublishedAction()).map(file => publishedLinkSchema.parse(withThumbnailOrigin(file, origin))) }
})
