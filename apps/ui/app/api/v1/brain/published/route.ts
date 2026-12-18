import { listWorkspacePublishedAction } from '@/app/api/_actions/publish.actions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi, publishedLinkSchema } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// What the workspace's coworkers published, as the Brain's Published lists it.
export const GET = apiRoute(mobileApi.listBrainPublished, { auth: 'member' }, async () => ({ links: (await listWorkspacePublishedAction()).map(file => publishedLinkSchema.parse(file)) }))
