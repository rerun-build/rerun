import 'server-only'
import { remoteOsSchema, type ComputerAdmin, type ComputerApprovals, type RemoteAdminChange } from '@rerun/contracts'

import { can, MissingPermissionError, type Actor } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { assertRoleHolds, contextCan } from '@/app/api/_auth/permissions'
import { resolveWorkspaceIdentities } from '@/app/api/_services/members.service'
import { computerAdminOf, setComputerAdmin } from '@/app/api/_services/remote-computer-admin.service'
import { hasLinkedComputers, listWorkspaceComputers, liveRow, liveRowByHandle, machineOpensTerminals, type RemoteComputerRow, type WorkspaceComputer } from '@/app/api/_services/remote-computers.service'
import type { ComputerItem, ComputersList, ComputerStatus } from '@/lib/computers/types'
import { AppError } from '@/lib/i18n/action-error'
import { assertContextFeature, FeatureUnavailableError } from '@/lib/workspace/features.server'

// A visitor who has not created an account has a workspace too, and no computers. Using them takes
// `computers.use`.
export function assertComputersFor(ctx: WorkspaceContext): void {
    if (ctx.authUser.is_anonymous) throw new AppError('computersOff')
    if (!contextCan(ctx, 'computers.use')) throw new MissingPermissionError('computers.use')
}

export function computersOpenTo(ctx: WorkspaceContext): boolean {
    return !ctx.authUser.is_anonymous && contextCan(ctx, 'computers.use')
}

// A role that manages the computers, or the person who linked it.
const canManageComputer = (ctx: WorkspaceContext, computer: Pick<WorkspaceComputer, 'linked_by'>) => contextCan(ctx, 'computers.manage') || computer.linked_by === ctx.userId

function statusOf(computer: WorkspaceComputer): ComputerStatus {
    const view = computer.view
    if (!view?.online) return 'offline'
    if (view.paused) return 'paused'
    return view.runningJobs > 0 ? 'busy' : 'online'
}

type Linker = { id: string; name: string }

async function linkersOf(ctx: WorkspaceContext, computers: Pick<WorkspaceComputer, 'linked_by'>[]): Promise<(userId: string | null) => Linker | null> {
    const people = await resolveWorkspaceIdentities(ctx.supabase, ctx.workspace.id, [...new Set(computers.flatMap(computer => (computer.linked_by ? [computer.linked_by] : [])))])
    return userId => {
        if (!userId) return null
        const person = people.get(userId)
        return { id: person?.id ?? userId, name: person?.name ?? person?.email ?? '' }
    }
}

async function adminFor(ctx: WorkspaceContext, row: RemoteComputerRow): Promise<ComputerAdmin | undefined> {
    return computerAdminOf(row, ctx.userId, (await linkersOf(ctx, [row]))(row.linked_by)?.name ?? '')
}

async function toItems(ctx: WorkspaceContext, computers: WorkspaceComputer[]): Promise<ComputerItem[]> {
    const linkerOf = await linkersOf(ctx, computers)
    return computers.map(computer => ({
        id: computer.id,
        name: computer.name,
        handle: computer.handle,
        os: remoteOsSchema.catch('linux').parse(computer.os),
        arch: computer.arch,
        hostname: computer.hostname,
        appVersion: computer.view?.appVersion ?? computer.app_version,
        linkedBy: linkerOf(computer.linked_by),
        linkedAt: computer.created_at,
        lastSeenAt: computer.view?.lastSeenAt ?? computer.last_seen_at,
        status: statusOf(computer),
        capabilities: computer.view?.capabilities ?? [],
        facts: computer.view?.facts ?? null,
        settings: computer.view?.settings ?? null,
        runningJobs: computer.view?.runningJobs ?? 0,
        admin: computerAdminOf(computer, ctx.userId, linkerOf(computer.linked_by)?.name ?? ''),
        canManage: canManageComputer(ctx, computer),
    }))
}

export async function workspaceComputerItems(ctx: WorkspaceContext): Promise<ComputersList> {
    const { computers, engine } = await listWorkspaceComputers(ctx.workspace.id)
    return { computers: await toItems(ctx, computers), engine }
}

// The same answer as the opening itself gives, before the button is shown.
export async function mayOpenMachineTerminal(ctx: WorkspaceContext): Promise<boolean> {
    if (!contextCan(ctx, 'workspace.machine')) return false
    try {
        await assertContextFeature(ctx, 'computer')
    } catch (err) {
        if (err instanceof FeatureUnavailableError) return false
        throw err
    }
    return machineOpensTerminals(ctx.workspace.id)
}

// The computers of the workspace, its own machine among them for whoever may open a terminal on it.
export async function computersPanel(ctx: WorkspaceContext): Promise<ComputersList> {
    const [list, machineTerminal] = await Promise.all([workspaceComputerItems(ctx), mayOpenMachineTerminal(ctx)])
    return { ...list, machineTerminal }
}

// What `#` offers in a composer, read each time one opens. A workspace without a computer, nearly
// all of them, answers without a call to its box.
export async function mentionComputerItems(ctx: WorkspaceContext): Promise<ComputersList> {
    if (!(await hasLinkedComputers(ctx.workspace.id))) return { computers: [], engine: 'none' }
    return workspaceComputerItems(ctx)
}

// A computer of the workspace whose settings the caller may change: an admin, or the person who linked it.
export async function managedComputer(ctx: WorkspaceContext, computerId: string): Promise<WorkspaceComputer> {
    const { computers } = await listWorkspaceComputers(ctx.workspace.id)
    const computer = computers.find(item => item.id === computerId)
    if (!computer) throw new AppError('computerNotFound')
    if (!canManageComputer(ctx, computer)) throw new AppError('computersAdminOnly')
    return computer
}

// The same rule for whoever acts through the public API, the phone or the hub's MCP server.
export async function assertActorManagesComputer(actor: Actor, computerId: string): Promise<void> {
    assertRoleHolds(actor, 'computers.use')
    const computer = await liveRow(actor.workspaceId, computerId)
    const person = actor.kind === 'user' ? actor : actor.limitedTo
    if (!can(actor, 'computers.manage') && computer.linked_by !== person?.userId) throw new AppError('computersAdminOnly')
}

// Admin commands of the computer a card names, for that card. Null when they cannot be steered from here.
export async function computerAdminByHandle(ctx: WorkspaceContext, handle: string): Promise<{ computerId: string; admin: ComputerAdmin | null }> {
    const row = await liveRowByHandle(ctx.workspace.id, handle)
    return { computerId: row.id, admin: (await adminFor(ctx, row)) ?? null }
}

export async function changeComputerAdmin(ctx: WorkspaceContext, computerId: string, change: RemoteAdminChange): Promise<ComputerAdmin> {
    const admin = await adminFor(ctx, await setComputerAdmin(ctx, computerId, change))
    if (!admin) throw new AppError('computerAdminNotReady')
    return admin
}

export async function computerApprovalsOf(ctx: WorkspaceContext, computer: WorkspaceComputer): Promise<ComputerApprovals> {
    const settings = computer.view?.settings
    return {
        id: computer.id,
        name: computer.name,
        handle: computer.handle,
        canManage: canManageComputer(ctx, computer),
        settings: settings ? { mode: settings.mode, coworkers: settings.coworkers, askAlways: settings.askAlways } : null,
        admin: await adminFor(ctx, computer),
    }
}
