import { loadBrainAccessDirectoryAction } from '@/app/api/_actions/brain.actions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The members the access of a page offers, with the Boxes each reaches.
export const GET = apiRoute(mobileApi.getBrainAccessDirectory, { auth: 'member' }, async () => (await loadBrainAccessDirectoryAction()) ?? { members: [] })
