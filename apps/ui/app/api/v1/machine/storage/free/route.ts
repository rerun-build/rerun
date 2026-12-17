import { freeMachineStorage } from '@/app/api/_services/machine-storage.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.freeMachineStorage, { auth: { permission: 'workspace.machine' } }, async ({ ctx, body }) => freeMachineStorage(ctx, body.refs))
