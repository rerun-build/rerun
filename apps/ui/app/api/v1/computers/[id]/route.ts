import { mobileApi } from '@rerun/contracts'

import { computerApprovalsOf, computersOpenTo, managedComputer } from '@/app/api/_services/remote-computer-items.service'
import { listWorkspaceComputers, updateComputerSettings } from '@/app/api/_services/remote-computers.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { AppError } from '@/lib/i18n/action-error'

export const dynamic = 'force-dynamic'

// The approval modes of the coworkers on one computer, as the app's settings show them.
export const GET = apiRoute(mobileApi.getComputerApprovals, { auth: 'member' }, async ({ ctx, params }) => {
    if (!computersOpenTo(ctx)) throw new AppError('computersOff')
    const computer = (await listWorkspaceComputers(ctx.workspace.id)).computers.find(item => item.id === params.id)
    if (!computer) throw new AppError('computerNotFound')
    return computerApprovalsOf(ctx, computer)
})

// Changed by an admin or the person who linked it, as on the web.
export const PATCH = apiRoute(mobileApi.updateComputerApprovals, { auth: 'member' }, async ({ ctx, params, body }) => {
    if (!computersOpenTo(ctx)) throw new AppError('computersOff')
    const computer = await managedComputer(ctx, params.id)
    const view = await updateComputerSettings(ctx.workspace.id, computer.id, body)
    return computerApprovalsOf(ctx, { ...computer, view })
})
