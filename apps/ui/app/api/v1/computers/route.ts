import { computersOpenTo, mayOpenMachineTerminal, mentionComputerItems } from '@/app/api/_services/remote-computer-items.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { canOpenTerminal } from '@/lib/computers/terminal'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The computers linked to the workspace, for the iOS app's `#` menu: what the web's dialog lists.
// Empty for a member Computers is not open to yet; `canLink` says whether the phone offers to link one.
export const GET = apiRoute(mobileApi.listComputers, { auth: 'member' }, async ({ ctx, query }) => {
    if (!computersOpenTo(ctx)) return { computers: [], engine: 'none', canLink: false }
    const [list, machineTerminal] = await Promise.all([mentionComputerItems(ctx), query.machine ? mayOpenMachineTerminal(ctx) : undefined])
    return { ...list, computers: list.computers.map(computer => ({ ...computer, terminal: canOpenTerminal(computer) })), canLink: true, machineTerminal }
})
