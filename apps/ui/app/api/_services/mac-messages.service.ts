import 'server-only'
import type { MessagesChats } from '@rerun/contracts'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { assertComputersFor, computersOpenTo, managedComputer, mentionComputerItems } from '@/app/api/_services/remote-computer-items.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import type { LinkedMacs } from '@/lib/computers/types'
import { supportsMessagesTrigger } from '@/lib/engine/client'
import { listMessagesChats } from '@/lib/engine/remote-client'

export async function linkedMacs(ctx: WorkspaceContext): Promise<LinkedMacs> {
    if (!computersOpenTo(ctx)) return { open: false, macs: [], engineTooOld: false }
    const { computers, engine } = await mentionComputerItems(ctx)
    const macs = computers.filter(computer => computer.os === 'mac').map(({ id, name, canManage }) => ({ id, name, manageable: canManage }))
    const engineTooOld = engine === 'needs-update' || (engine === 'ok' && macs.length > 0 && !(await supportsMessagesTrigger(await getWorkspaceConnection(ctx.workspace.id))))
    return { open: true, macs, engineTooOld }
}

export async function macMessagesChats(ctx: WorkspaceContext, computerId: string): Promise<MessagesChats> {
    assertComputersFor(ctx)
    const computer = await managedComputer(ctx, computerId)
    return listMessagesChats(await getWorkspaceConnection(ctx.workspace.id), computer.id)
}
