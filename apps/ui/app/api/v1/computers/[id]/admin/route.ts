import { mobileApi } from '@rerun/contracts'

import { changeComputerAdmin, computersOpenTo } from '@/app/api/_services/remote-computer-items.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { AppError } from '@/lib/i18n/action-error'

export const dynamic = 'force-dynamic'

// Admin commands turned on or off from the phone, by the person who linked the computer only.
export const PUT = apiRoute(mobileApi.setComputerAdmin, { auth: 'member' }, async ({ ctx, params, body }) => {
    if (!computersOpenTo(ctx)) throw new AppError('computersOff')
    return changeComputerAdmin(ctx, params.id, body)
})
