'use server'

import { remoteAdminChangeSchema, remoteComputerRuleSchema, remoteComputerSettingsPatchSchema, remoteOsSchema, type ComputerAdmin, type RemoteAdminChange, type RemoteComputerRule, type RemoteComputerSettingsPatch, type RemoteOs } from '@rerun/contracts'
import { z } from 'zod'

import { requireWorkspaceContext, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { addComputerRule, computerIdByHandle, computerJobLogs, computerJobs, linkComputer, removeMcpLaunch, removeScreenGrant, revokeComputer, screenCaptureOf, stopComputerJob, stopScreenControl, updateComputerSettings, type WorkspaceComputer } from '@/app/api/_services/remote-computers.service'
import type { RemoteJob, RemoteJobLogs } from '@rerun/contracts'
import type { ComputersList } from '@/lib/computers/types'
import { assertComputersFor, changeComputerAdmin, computerAdminByHandle, managedComputer, mentionComputerItems, workspaceComputerItems } from '@/app/api/_services/remote-computer-items.service'
import { EngineRequestError } from '@/lib/engine/client'
import { AppError, failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'

async function computersContext(): Promise<WorkspaceContext> {
    const ctx = await requireWorkspaceContext()
    assertComputersFor(ctx)
    return ctx
}

export async function listComputersAction(): Promise<({ ok: true } & ComputersList) | ActionFailure> {
    try {
        const ctx = await computersContext()
        return { ok: true, ...(await workspaceComputerItems(ctx)) }
    } catch (err) {
        return failureOf(err)
    }
}

export async function listMentionComputersAction(): Promise<({ ok: true } & ComputersList) | ActionFailure> {
    try {
        const ctx = await computersContext()
        return { ok: true, ...(await mentionComputerItems(ctx)) }
    } catch (err) {
        return failureOf(err)
    }
}

const linkSchema = z.object({
    name: z.string(),
    os: remoteOsSchema,
    arch: z.string().max(32),
    hostname: z.string().max(255),
    appVersion: z.string().max(64),
})

export type LinkThisComputerInput = { name: string; os: RemoteOs; arch: string; hostname: string; appVersion: string }

// Called by the page inside the desktop app, which hands the token straight to the app: it is shown
// to nothing else and never stored by the page.
export async function linkThisComputerAction(input: LinkThisComputerInput): Promise<{ ok: true; computer: { id: string; name: string; handle: string }; token: string; workspace: { id: number; name: string } } | ActionFailure> {
    try {
        const ctx = await computersContext()
        const parsed = linkSchema.safeParse(input)
        if (!parsed.success) return failure('computerNameInvalid')
        const { computer, token } = await linkComputer({ workspaceId: ctx.workspace.id, userId: ctx.userId, ...parsed.data })
        return { ok: true, computer: { id: computer.id, name: computer.name, handle: computer.handle }, token, workspace: { id: ctx.workspace.id, name: ctx.workspace.name ?? '' } }
    } catch (err) {
        return failureOf(err)
    }
}

async function managedComputerOfCaller(computerId: string): Promise<{ ctx: WorkspaceContext; computer: WorkspaceComputer }> {
    const ctx = await computersContext()
    return { ctx, computer: await managedComputer(ctx, computerId) }
}

export async function updateComputerSettingsAction(computerId: string, patch: RemoteComputerSettingsPatch): Promise<{ ok: true } | ActionFailure> {
    try {
        const settings = remoteComputerSettingsPatchSchema.safeParse(patch)
        if (!settings.success) return failure('generic')
        const { ctx } = await managedComputerOfCaller(computerId)
        await updateComputerSettings(ctx.workspace.id, computerId, settings.data)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

// Admin commands, for the person who linked the computer and no one else.
export async function setComputerAdminAction(computerId: string, change: RemoteAdminChange): Promise<{ ok: true; admin: ComputerAdmin } | ActionFailure> {
    try {
        const parsed = remoteAdminChangeSchema.safeParse(change)
        if (!parsed.success) return failure('generic')
        return { ok: true, admin: await changeComputerAdmin(await computersContext(), computerId, parsed.data) }
    } catch (err) {
        return failureOf(err)
    }
}

// What the card of a command that needs sudo shows, read again while it is open.
export async function computerAdminAction(handle: string): Promise<{ ok: true; computerId: string; admin: ComputerAdmin | null } | ActionFailure> {
    try {
        return { ok: true, ...(await computerAdminByHandle(await computersContext(), handle)) }
    } catch (err) {
        return failureOf(err)
    }
}

export async function removeScreenGrantAction(computerId: string, grantId: string): Promise<{ ok: true } | ActionFailure> {
    try {
        const { ctx } = await managedComputerOfCaller(computerId)
        await removeScreenGrant(ctx.workspace.id, computerId, grantId)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

export async function removeMcpLaunchAction(computerId: string, launchId: string): Promise<{ ok: true } | ActionFailure> {
    try {
        const { ctx } = await managedComputerOfCaller(computerId)
        await removeMcpLaunch(ctx.workspace.id, computerId, launchId)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

export async function unlinkComputerAction(computerId: string): Promise<{ ok: true } | ActionFailure> {
    try {
        const { ctx } = await managedComputerOfCaller(computerId)
        await revokeComputer(ctx.workspace.id, computerId)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

// "Always allow" on a computer's card: any member who may answer the card may keep the answer, as
// any member may use the computer through the coworkers.
export async function allowOnComputerAction(computerId: string, rule: RemoteComputerRule): Promise<{ ok: true } | ActionFailure> {
    try {
        const parsed = remoteComputerRuleSchema.safeParse(rule)
        if (!parsed.success) return failure('generic')
        const ctx = await computersContext()
        await addComputerRule(ctx.workspace.id, computerId, parsed.data)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

// The jobs a computer runs, for its detail. `jobs` is null while the computer is offline.
export async function computerJobsAction(computerId: string): Promise<{ ok: true; jobs: RemoteJob[] | null } | ActionFailure> {
    try {
        const ctx = await computersContext()
        return { ok: true, jobs: await computerJobs(ctx.workspace.id, computerId) }
    } catch (err) {
        return failureOf(err)
    }
}

// One job as the chat card shows it, read from the computer named by its #handle. `gone` says it
// cannot be read any more: the computer was removed, or no longer knows the job. Any other failure
// (the box restarting, the hub out of reach) is one to try again.
export async function computerJobAction(handle: string, jobId: string): Promise<{ ok: true; logs: RemoteJobLogs | null; gone?: boolean } | ActionFailure> {
    try {
        const ctx = await computersContext()
        return { ok: true, logs: await computerJobLogs(ctx.workspace.id, handle, jobId) }
    } catch (err) {
        if ((err instanceof AppError && err.code === 'computerNotFound') || (err instanceof EngineRequestError && err.status === 404)) return { ok: true, logs: null, gone: true }
        return failureOf(err)
    }
}

// Any member may stop a job: any member may start one through their coworkers.
export async function stopComputerJobAction(computer: { id?: string; handle?: string }, jobId: string): Promise<{ ok: true; job: RemoteJob | null } | ActionFailure> {
    try {
        const ctx = await computersContext()
        const computerId = computer.id ?? (await computerIdByHandle(ctx.workspace.id, computer.handle ?? ''))
        return { ok: true, job: await stopComputerJob(ctx.workspace.id, computerId, jobId) }
    } catch (err) {
        return failureOf(err)
    }
}

// Stop on the receipt of a screen session: the coworker lets go of the window right away.
export async function stopScreenControlAction(sessionId: string): Promise<boolean> {
    return stopScreenControl(sessionId).catch(() => false)
}

// The capture a step of the thread opens on, while the coworker's machine keeps it; null after.
export async function screenCaptureAction(sessionId: string, captureId: string): Promise<string | null> {
    return screenCaptureOf(sessionId, captureId).catch(() => null)
}
