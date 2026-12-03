import 'server-only'
import { workspaceSetupSchema, type CreateOrganizationWorkspaceInput, type WorkspaceSetup } from '@rerun/contracts'

import type { Database, Json } from '@/app/api/database.types'
import { organizationContextFor, type OrganizationContext } from '@/ee/services/organization-context.service'
import { emitWebhookEvent } from '@/lib/webhooks/emit'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { triggerTask } from '@rerun/cloud/tasks'
import { runAccountTool } from './workspace-tools'

type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

export const WORKSPACE_SETUP_TASK = 'organization-workspace-setup'

type SetupSpec = Pick<CreateOrganizationWorkspaceInput, 'boxes' | 'coworkers'>

export type WorkspaceSetupPayload = SetupSpec & { organizationId: string; userId: string; workspaceId: number }

const BOXES_STEP = 'boxes'
const coworkerStep = (name: string, index: number) => `coworker:${index + 1}:${name}`

function firstSetup({ boxes, coworkers }: SetupSpec): WorkspaceSetup {
    const steps = [...(boxes.length > 0 ? [BOXES_STEP] : []), ...coworkers.map((coworker, index) => coworkerStep(coworker.name, index))]
    return { status: 'pending', steps: steps.map(name => ({ name, status: 'pending' as const })), updatedAt: new Date().toISOString() }
}

async function writeSetup(workspaceId: number, setup: WorkspaceSetup): Promise<void> {
    const { error } = await createServiceRoleClient()
        .from('workspaces')
        .update<WorkspaceUpdate>({ organization_setup: { ...setup, updatedAt: new Date().toISOString() } as unknown as Json })
        .eq('id', workspaceId)
    if (error) throw new Error(error.message)
}

async function readSetup(workspaceId: number): Promise<WorkspaceSetup | null> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['organization_setup'] as const, { id: workspaceId })
    const parsed = workspaceSetupSchema.safeParse(data?.organization_setup)
    return parsed.success ? parsed.data : null
}

// The Boxes and coworkers a creation asked for are made in the background: the first Box claims the
// machine, which takes longer than a request should wait. `setup` says where it stands meanwhile.
export async function startWorkspaceSetup(ctx: OrganizationContext, workspaceId: number, spec: SetupSpec): Promise<void> {
    await writeSetup(workspaceId, firstSetup(spec))
    const payload: WorkspaceSetupPayload = { ...spec, organizationId: ctx.organization.id, userId: ctx.userId, workspaceId }
    try {
        await triggerTask(WORKSPACE_SETUP_TASK, payload, { idempotencyKey: `workspace-setup:${workspaceId}` })
    } catch (err) {
        console.error('[organization-api] could not start the setup of a workspace', workspaceId, err)
        await finish(workspaceId, { ...firstSetup(spec), status: 'failed', steps: firstSetup(spec).steps.map(step => ({ ...step, status: 'failed', error: 'The setup could not start. Create the Boxes and coworkers with the API.' })) })
    }
}

function errorOf(err: unknown): string {
    return err instanceof Error ? err.message : 'The step failed'
}

async function finish(workspaceId: number, setup: WorkspaceSetup): Promise<WorkspaceSetup> {
    const done: WorkspaceSetup = { ...setup, status: setup.steps.every(step => step.status === 'ready') ? 'ready' : 'failed' }
    await writeSetup(workspaceId, done)
    await emitWebhookEvent(workspaceId, { type: done.status === 'ready' ? 'workspace.ready' : 'workspace.setup_failed', dedupKey: `workspace-setup:${workspaceId}:${done.status}`, data: { setup: done } }, { waitForFirstAttempt: true })
    return done
}

// Each step is written as it ends, and a step already done is not done twice when the task runs again.
export async function runWorkspaceSetup(payload: WorkspaceSetupPayload): Promise<WorkspaceSetup> {
    const { workspaceId } = payload
    const setup = (await readSetup(workspaceId)) ?? firstSetup(payload)
    const ctx = await organizationContextFor(payload.organizationId, payload.userId)
    if (!ctx) return finish(workspaceId, { ...setup, steps: setup.steps.map(step => (step.status === 'ready' ? step : { ...step, status: 'failed', error: 'The person whose key started this setup left the organization.' })) })

    const steps = new Map(setup.steps.map(step => [step.name, step]))
    const save = async (name: string, change: Partial<WorkspaceSetup['steps'][number]>) => {
        steps.set(name, { ...(steps.get(name) ?? { name, status: 'pending' }), ...change })
        await writeSetup(workspaceId, { ...setup, status: 'running', steps: [...steps.values()] })
    }
    await writeSetup(workspaceId, { ...setup, status: 'running' })

    if (payload.boxes.length > 0 && steps.get(BOXES_STEP)?.status !== 'ready') {
        await save(BOXES_STEP, { status: 'running', error: undefined })
        try {
            const out = (await runAccountTool(ctx, 'write', workspaceId, 'create_boxes', { names: payload.boxes.map(box => box.name) })) as { failed?: { name: string; error: string }[] }
            await save(BOXES_STEP, out.failed?.length ? { status: 'failed', error: out.failed.map(box => `${box.name}: ${box.error}`).join('; ') } : { status: 'ready' })
        } catch (err) {
            await save(BOXES_STEP, { status: 'failed', error: errorOf(err) })
        }
    }

    const { data: spaces } = await selectAll(createServiceRoleClient(), 'spaces', ['id', 'name'] as const, { workspace_id: workspaceId }, { column: 'created_at', ascending: true })
    const boxIds = new Map((spaces ?? []).map(space => [(space.name ?? '').trim().toLowerCase(), space.id]))

    for (const [index, coworker] of payload.coworkers.entries()) {
        const name = coworkerStep(coworker.name, index)
        if (steps.get(name)?.status === 'ready') continue
        const { box, ...args } = coworker
        const spaceId = boxIds.get(box.trim().toLowerCase())
        if (!spaceId) {
            await save(name, { status: 'failed', error: `There is no Box named "${box}" in this workspace.` })
            continue
        }
        await save(name, { status: 'running', error: undefined })
        try {
            await runAccountTool(ctx, 'write', workspaceId, 'create_agent', { ...args, spaceId })
            await save(name, { status: 'ready' })
        } catch (err) {
            await save(name, { status: 'failed', error: errorOf(err) })
        }
    }

    return finish(workspaceId, { ...setup, steps: [...steps.values()] })
}
