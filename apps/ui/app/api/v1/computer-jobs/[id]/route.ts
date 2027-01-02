import { mobileApi } from '@rerun/contracts'

import { assertComputersFor } from '@/app/api/_services/remote-computer-items.service'
import { computerIdByHandle, readComputerJob, stopComputerJob } from '@/app/api/_services/remote-computers.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'

export const dynamic = 'force-dynamic'

// The card of a job a coworker started on a computer, read again while it runs.
export const GET = apiRoute(mobileApi.getComputerJob, { auth: 'member' }, async ({ ctx, params, query }) => {
    assertComputersFor(ctx)
    const { logs, gone = false } = await readComputerJob(ctx.workspace.id, query.computer, params.id)
    return { job: logs?.job ?? null, output: logs?.output ?? '', gone }
})

// Any member may stop a job, as on the web.
export const DELETE = apiRoute(mobileApi.stopComputerJob, { auth: 'member' }, async ({ ctx, params, query }) => {
    assertComputersFor(ctx)
    await stopComputerJob(ctx.workspace.id, await computerIdByHandle(ctx.workspace.id, query.computer), params.id)
})
