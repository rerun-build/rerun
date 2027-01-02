import { mobileApi } from '@rerun/contracts'

import { openTerminalAction } from '@/app/api/_actions/terminal.actions'
import { ApiError, apiRoute, deniedStatus } from '@/app/api/v1/_lib/api-route'

export const dynamic = 'force-dynamic'

// The socket of one terminal, on the machine or on a linked computer, with the same checks as the web.
export const POST = apiRoute(mobileApi.openTerminal, { auth: 'member' }, async ({ body }) => {
    const opened = await openTerminalAction(body)
    if (!opened.ok) throw new ApiError(deniedStatus(opened.denied, 503), opened)
    return { socketUrl: opened.socketUrl }
})
