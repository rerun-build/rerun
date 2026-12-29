import { mobileApi } from '@rerun/contracts'

import { startMachineUpdate } from '@/app/api/_services/gateway.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { refusal } from '@/lib/i18n/action-error'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.updateMachine, { auth: { permission: 'workspace.machine' } }, async ({ ctx }) => {
    if (!(await startMachineUpdate(ctx.workspace.id))) throw new ApiError(409, refusal('updateMachineFailed'))
})
