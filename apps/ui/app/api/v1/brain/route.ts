import { loadBrainAction } from '@/app/api/_actions/brain.actions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getBrain, { auth: 'member' }, async () => loadBrainAction())
