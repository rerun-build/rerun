import { readMachineStorageView } from '@/app/api/_services/machine-storage.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getMachineStorage, { auth: 'member' }, async ({ ctx, query }) => readMachineStorageView(ctx, { fresh: query.fresh === '1' }))
