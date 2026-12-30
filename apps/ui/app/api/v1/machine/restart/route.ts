import { mobileApi } from '@rerun/contracts'

import { startMachineRestart, stopMachineRestart } from '@/app/api/_services/machine-restart.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { AppError, refusal, refusalOf } from '@/lib/i18n/action-error'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.restartMachine, { auth: { permission: 'workspace.machine' } }, async ({ ctx, body }) => {
    const state = await startMachineRestart(ctx.workspace.id, body.mode).catch((err: unknown) => {
        if (err instanceof AppError) throw new ApiError(409, refusalOf(err))
        throw err
    })
    if (!state) throw new ApiError(409, refusal('restartMachineFailed'))
})

export const DELETE = apiRoute(mobileApi.cancelMachineRestart, { auth: { permission: 'workspace.machine' } }, async ({ ctx }) => {
    await stopMachineRestart(ctx.workspace.id)
})
