import 'server-only'

import type { TemplateKeepOff } from '@rerun/contracts'
import { triggerTask } from '@rerun/cloud/tasks'

import { AuthorizationError } from '@/app/api/_auth/errors'
import type { Database } from '@/app/api/database.types'
import type { ConsoleTemplateInstall, TemplateInstallProblem } from '@/ee/components/organization/types'
import { batchesOf } from '@/ee/lib/organizations/batches'
import { organizationWorkspaceStatus } from '@/ee/lib/organizations/workspace-state'
import { EngineUnreachableError } from '@/lib/engine/client/errors'
import { AppError, type ErrorCode } from '@/lib/i18n/action-error'
import { randomUuid } from '@/lib/random-uuid'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { organizationContextFor, readOrganizationWorkspaces, type OrganizationContext, type OrganizationWorkspaceRow } from './organization-context.service'
import { installOrganizationTemplates, loadOrganizationTemplate } from './organization-templates.service'

// A template installed in several clients at once: one background run per client, since taking a machine
// or waking one lasts longer than a request. The row of a client says it is on its way or why it is not,
// and goes once its coworkers are there.

type InstallRow = Database['public']['Tables']['organization_template_installs']['Row']
type InstallInsert = Database['public']['Tables']['organization_template_installs']['Insert']
type InstallUpdate = Database['public']['Tables']['organization_template_installs']['Update']

const TEMPLATE_INSTALL_TASK = 'organization-template-install'

export type TemplateInstallPayload = { organizationId: string; userId: string; templateId: string; workspaceId: number; runId: string } & TemplateKeepOff

const INSTALL_COLUMNS = ['template_id', 'workspace_id', 'run_id', 'status', 'reason', 'started_at', 'updated_at'] as const

// The attempts of the task and the waits between them end well inside it.
const STALE_AFTER_MS = 60 * 60_000
// One that has not started waits its turn: a request may name hundreds of clients, and every organization shares the queue.
const QUEUED_FOR_MS = 24 * 60 * 60_000
const TRIGGERS_AT_ONCE = 20

const PROBLEMS: readonly TemplateInstallProblem[] = ['archived', 'suspended', 'restoring', 'machine', 'outdated', 'empty', 'stopped', 'partial', 'failed']

// The refusals another attempt would meet again.
const FINAL_REFUSALS: Partial<Record<ErrorCode, TemplateInstallProblem>> = { keepOffNeedsUpdate: 'outdated', templateHasNoCoworker: 'empty' }

type StoredInstall = Pick<InstallRow, (typeof INSTALL_COLUMNS)[number]>

function toConsoleInstall(row: StoredInstall): ConsoleTemplateInstall {
    if (row.status === 'waiting' && !isStale(row)) return { workspaceId: row.workspace_id, status: 'waiting', problem: null }
    const problem = row.status === 'waiting' ? 'stopped' : (PROBLEMS.find(known => known === row.reason) ?? 'failed')
    return { workspaceId: row.workspace_id, status: 'failed', problem }
}

function isStale(row: StoredInstall): boolean {
    return Date.now() - Date.parse(row.updated_at) > (row.started_at ? STALE_AFTER_MS : QUEUED_FOR_MS)
}

async function readRows(ctx: OrganizationContext, filter: { template_id?: string } = {}): Promise<StoredInstall[]> {
    const { data, error } = await selectAll(ctx.supabase, 'organization_template_installs', INSTALL_COLUMNS, { organization_id: ctx.organization.id, ...filter })
    if (error) throw new Error(error.message)
    return data ?? []
}

export async function readTemplateInstalls(ctx: OrganizationContext): Promise<Map<string, ConsoleTemplateInstall[]>> {
    const byTemplate = Map.groupBy(await readRows(ctx), row => row.template_id)
    return new Map([...byTemplate].map(([id, rows]) => [id, rows.map(toConsoleInstall)]))
}

type TemplateInstallStatus = { workspaceId: number; status: 'installed' | 'waiting' | 'failed'; problem: TemplateInstallProblem | null }

export async function listTemplateInstalls(ctx: OrganizationContext, templateId: string): Promise<TemplateInstallStatus[]> {
    const [{ installedIn }, rows] = await Promise.all([loadOrganizationTemplate(ctx, templateId), readRows(ctx, { template_id: templateId })])
    const installs = rows.map(toConsoleInstall)
    const partial = new Set(installs.filter(({ problem }) => problem === 'partial').map(({ workspaceId }) => workspaceId))
    const whole = installedIn.filter(workspaceId => !partial.has(workspaceId))
    return [...whole.map(workspaceId => ({ workspaceId, status: 'installed' as const, problem: null })), ...installs.filter(({ workspaceId }) => partial.has(workspaceId) || !installedIn.includes(workspaceId))]
}

// Why nothing can be installed in these workspaces today. One with no machine yet is not among them: its
// first coworker takes it one.
async function problemsOf(ctx: OrganizationContext, workspaces: OrganizationWorkspaceRow[]): Promise<Map<number, TemplateInstallProblem>> {
    const reads = await Promise.all(batchesOf(workspaces.map(workspace => workspace.id)).map(ids => selectAll(ctx.supabase, 'engine_pool', ['claimed_by_workspace_id', 'status'] as const, { claimed_by_workspace_id: ids })))
    const failed = reads.find(({ error }) => error)
    if (failed?.error) throw new Error(failed.error.message)
    const down = new Set(reads.flatMap(({ data }) => data ?? []).flatMap(machine => (machine.status === 'error' ? [machine.claimed_by_workspace_id] : [])))
    return new Map(
        workspaces.flatMap(workspace => {
            const status = organizationWorkspaceStatus(workspace)
            const problem = status !== 'active' ? status : workspace.boxes_archived_at ? 'restoring' : down.has(workspace.id) ? 'machine' : null
            return problem ? [[workspace.id, problem] as const] : []
        }),
    )
}

// A client that has it, or that it is already on its way to, is left as it is.
export async function startTemplateInstalls(ctx: OrganizationContext, templateId: string, workspaceIds: number[], keepOff: TemplateKeepOff = {}): Promise<TemplateInstallStatus[]> {
    const [template, ours, rows] = await Promise.all([loadOrganizationTemplate(ctx, templateId), readOrganizationWorkspaces(ctx), readRows(ctx, { template_id: templateId })])
    const asked = new Set(workspaceIds)
    const chosen = ours.filter(workspace => asked.has(workspace.id))
    if (chosen.length !== asked.size) throw new AuthorizationError('workspaceNotFound')
    if (template.coworkers.length === 0) throw new AppError('templateHasNoCoworker', { title: template.name })

    const settled = new Set([...template.installedIn, ...rows.filter(row => toConsoleInstall(row).status === 'waiting').map(row => row.workspace_id)])
    const targets = chosen.filter(workspace => !settled.has(workspace.id))
    if (targets.length > 0) {
        const problems = await problemsOf(ctx, targets)
        const runId = randomUuid()
        await forgetRuns(
            ctx,
            templateId,
            rows.filter(row => targets.some(workspace => workspace.id === row.workspace_id)),
        )
        const started = await writeInstalls(
            ctx,
            targets.map(workspace => {
                const problem = problems.get(workspace.id) ?? null
                return { template_id: templateId, workspace_id: workspace.id, organization_id: ctx.organization.id, run_id: runId, status: problem ? 'failed' : 'waiting', reason: problem }
            }),
        )
        const payloads = started.map(workspaceId => ({ ...keepOff, organizationId: ctx.organization.id, userId: ctx.userId, templateId, workspaceId, runId }))
        for (let from = 0; from < payloads.length; from += TRIGGERS_AT_ONCE) await Promise.all(payloads.slice(from, from + TRIGGERS_AT_ONCE).map(startRun))
    }
    return (await listTemplateInstalls(ctx, templateId)).filter(install => asked.has(install.workspaceId))
}

// Named by their run: a row another request wrote in the meantime is not theirs to remove.
async function forgetRuns(ctx: OrganizationContext, templateId: string, rows: StoredInstall[]): Promise<void> {
    if (rows.length === 0) return
    const { error } = await ctx.supabase
        .from('organization_template_installs')
        .delete()
        .eq('template_id', templateId)
        .in('run_id', [...new Set(rows.map(row => row.run_id))])
        .in(
            'workspace_id',
            rows.map(row => row.workspace_id),
        )
    if (error) throw new Error(error.message)
}

// The workspaces whose install starts here: one that another request started first is not written over.
async function writeInstalls(ctx: OrganizationContext, rows: InstallInsert[]): Promise<number[]> {
    const { data, error } = await ctx.supabase
        .from('organization_template_installs')
        .upsert<InstallInsert>(rows, { onConflict: 'template_id,workspace_id', ignoreDuplicates: true })
        .select('workspace_id, status')
    if (error) throw new Error(error.message)
    return (data ?? []).filter(row => row.status === 'waiting').map(row => row.workspace_id)
}

async function startRun(payload: TemplateInstallPayload): Promise<void> {
    try {
        await triggerTask(TEMPLATE_INSTALL_TASK, payload, { idempotencyKey: `template-install:${payload.runId}:${payload.workspaceId}` })
    } catch (err) {
        console.error('[organizations] could not start the install of a template', payload.templateId, payload.workspaceId, err)
        await updateRun(payload, { status: 'failed', reason: 'stopped' })
    }
}

async function updateRun({ templateId, workspaceId, runId }: TemplateInstallPayload, patch: InstallUpdate): Promise<void> {
    const { error } = await createServiceRoleClient()
        .from('organization_template_installs')
        .update<InstallUpdate>({ ...patch, updated_at: new Date().toISOString() })
        .eq('template_id', templateId)
        .eq('workspace_id', workspaceId)
        .eq('run_id', runId)
    if (error) throw new Error(error.message)
}

async function endRun({ templateId, workspaceId, runId }: TemplateInstallPayload): Promise<void> {
    const { error } = await createServiceRoleClient().from('organization_template_installs').delete().eq('template_id', templateId).eq('workspace_id', workspaceId).eq('run_id', runId)
    if (error) throw new Error(error.message)
}

function isUnreachable(err: unknown): boolean {
    return err instanceof EngineUnreachableError || (err instanceof Error && err.cause instanceof EngineUnreachableError)
}

// Safe to run again: a template already in the workspace answers the coworkers it put there. A failure
// another attempt may get past is thrown for the task to try again, its reason kept for the last one.
export async function runTemplateInstall(payload: TemplateInstallPayload): Promise<void> {
    const { organizationId, userId, templateId, workspaceId, runId, keepRoutinesOff, keepWebhooksOff } = payload
    const { data: row, error } = await selectMaybeSingle(createServiceRoleClient(), 'organization_template_installs', ['status'] as const, { template_id: templateId, workspace_id: workspaceId, run_id: runId })
    if (error) throw new Error(error.message)
    if (row?.status !== 'waiting') return

    const ctx = await organizationContextFor(organizationId, userId)
    if (!ctx || ctx.organization.status !== 'active') return updateRun(payload, { status: 'failed', reason: 'stopped' })
    const workspace = (await readOrganizationWorkspaces(ctx)).find(candidate => candidate.id === workspaceId)
    if (!workspace) return endRun(payload)
    const problem = (await problemsOf(ctx, [workspace])).get(workspaceId)
    if (problem) return updateRun(payload, { status: 'failed', reason: problem })

    await updateRun(payload, { started_at: new Date().toISOString() })
    try {
        const [{ failed }] = await installOrganizationTemplates(ctx, workspaceId, [{ id: templateId, keepRoutinesOff, keepWebhooksOff }])
        // Installing it again would leave the ones that are there and add none.
        if (failed.length > 0) return await updateRun(payload, { status: 'failed', reason: 'partial' })
    } catch (err) {
        const refusal = err instanceof AppError ? FINAL_REFUSALS[err.code] : undefined
        if (refusal) return updateRun(payload, { status: 'failed', reason: refusal })
        await updateRun(payload, { reason: isUnreachable(err) ? 'machine' : 'failed' })
        throw err
    }
    await endRun(payload)
}

// Past the last attempt, with the reason it left.
export async function failTemplateInstall(payload: TemplateInstallPayload): Promise<void> {
    await updateRun(payload, { status: 'failed' })
}
