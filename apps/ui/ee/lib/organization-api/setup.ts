import 'server-only'
import { workspaceSetupSchema, type CreateOrganizationWorkspaceInput, type WorkspaceSetup } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { organizationContextFor, type OrganizationContext } from '@/ee/services/organization-context.service'
import { installOrganizationTemplates } from '@/ee/services/organization-templates.service'
import { emitWebhookEvent } from '@/lib/webhooks/emit'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { toJson } from '@rerun/db/json'
import { triggerTask } from '@rerun/cloud/tasks'
import { runAccountTool } from './workspace-tools'

type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

export const WORKSPACE_SETUP_TASK = 'organization-workspace-setup'

// `templates` may be missing from a payload written before templates could be asked for.
type SetupSpec = Pick<CreateOrganizationWorkspaceInput, 'boxes' | 'coworkers'> & { templates?: CreateOrganizationWorkspaceInput['templates'] }

export type WorkspaceSetupPayload = SetupSpec & { organizationId: string; userId: string; workspaceId: number }

const BOXES_STEP = 'boxes'
const coworkerStep = (name: string, index: number) => `coworker:${index + 1}:${name}`
const templateStep = (id: string, index: number) => `template:${index + 1}:${id}`
const nameKey = (name: string) => name.trim().toLowerCase()

const COULD_NOT_START = 'The setup could not start. Create the Boxes and coworkers, and install the templates, with the API.'
const STOPPED = 'The setup stopped before this step ended. Create what is missing with the API.'
const AUTHOR_LEFT = 'The person whose key started this setup left the organization.'

// Three attempts of the task and the waits between them end well inside it: a setup nothing has
// written to for that long has nobody working on it any more.
export const SETUP_STALE_AFTER_MS = 60 * 60_000

// A setup as it ends when nobody carries on with it: what did not end is failed, with the reason.
export function stoppedSetup(setup: WorkspaceSetup, error = STOPPED): WorkspaceSetup {
    const steps = setup.steps.map(step => (step.status === 'ready' || step.status === 'failed' ? step : { ...step, status: 'failed' as const, error }))
    return { ...setup, steps, status: steps.every(step => step.status === 'ready') ? 'ready' : 'failed' }
}

function firstSetup({ boxes, coworkers, templates = [] }: SetupSpec): WorkspaceSetup {
    const steps = [...(boxes.length > 0 ? [BOXES_STEP] : []), ...coworkers.map((coworker, index) => coworkerStep(coworker.name, index)), ...templates.map((template, index) => templateStep(template.id, index))]
    return { status: 'pending', steps: steps.map(name => ({ name, status: 'pending' as const })), updatedAt: new Date().toISOString() }
}

async function writeSetup(workspaceId: number, setup: WorkspaceSetup): Promise<void> {
    const { error } = await createServiceRoleClient()
        .from('workspaces')
        .update<WorkspaceUpdate>({ organization_setup: toJson({ ...setup, updatedAt: new Date().toISOString() }) })
        .eq('id', workspaceId)
    if (error) throw new Error(error.message)
}

async function readSetup(workspaceId: number): Promise<WorkspaceSetup | null> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['organization_setup'] as const, { id: workspaceId })
    const parsed = workspaceSetupSchema.safeParse(data?.organization_setup)
    return parsed.success ? parsed.data : null
}

// The Boxes, coworkers and templates a creation asked for are made in the background: the first Box claims the
// machine, which takes longer than a request should wait. `setup` says where it stands meanwhile.
export async function startWorkspaceSetup(ctx: OrganizationContext, workspaceId: number, spec: SetupSpec): Promise<void> {
    await writeSetup(workspaceId, firstSetup(spec))
    const payload: WorkspaceSetupPayload = { ...spec, organizationId: ctx.organization.id, userId: ctx.userId, workspaceId }
    try {
        await triggerTask(WORKSPACE_SETUP_TASK, payload, { idempotencyKey: `workspace-setup:${workspaceId}` })
    } catch (err) {
        console.error('[organization-api] could not start the setup of a workspace', workspaceId, err)
        await finish(workspaceId, stoppedSetup(firstSetup(spec), COULD_NOT_START))
    }
}

function errorOf(err: unknown): string {
    return err instanceof Error ? err.message : 'The step failed'
}

async function finish(workspaceId: number, setup: WorkspaceSetup): Promise<WorkspaceSetup> {
    const done = stoppedSetup(setup)
    await writeSetup(workspaceId, done)
    await emitWebhookEvent(workspaceId, { type: done.status === 'ready' ? 'workspace.ready' : 'workspace.setup_failed', dedupKey: `workspace-setup:${workspaceId}:${done.status}`, data: { setup: done } }, { waitForFirstAttempt: true })
    return done
}

// When the task gave up for good: the setup ends failed and the webhooks hear it, instead of reading
// `running` for ever. One that already ended is left as it is.
export async function failWorkspaceSetup(payload: WorkspaceSetupPayload): Promise<void> {
    const setup = (await readSetup(payload.workspaceId)) ?? firstSetup(payload)
    if (setup.status === 'ready' || setup.status === 'failed') return
    await finish(payload.workspaceId, setup)
}

async function readBoxIds(workspaceId: number): Promise<Map<string, string>> {
    const { data: spaces } = await selectAll(createServiceRoleClient(), 'spaces', ['id', 'name'] as const, { workspace_id: workspaceId }, { column: 'created_at', ascending: true })
    return new Map((spaces ?? []).map(space => [nameKey(space.name ?? ''), space.id]))
}

// Each step is written as it ends. When the task runs again, a step already done is skipped, and one
// it was stopped in the middle of only makes what is not there yet.
export async function runWorkspaceSetup(payload: WorkspaceSetupPayload): Promise<WorkspaceSetup> {
    const { workspaceId } = payload
    const setup = (await readSetup(workspaceId)) ?? firstSetup(payload)
    const ctx = await organizationContextFor(payload.organizationId, payload.userId)
    if (!ctx) return finish(workspaceId, stoppedSetup(setup, AUTHOR_LEFT))
    const interrupted = new Set(setup.steps.filter(step => step.status === 'running').map(step => step.name))

    const steps = new Map(setup.steps.map(step => [step.name, step]))
    const save = async (name: string, change: Partial<WorkspaceSetup['steps'][number]>) => {
        steps.set(name, { ...(steps.get(name) ?? { name, status: 'pending' }), ...change })
        await writeSetup(workspaceId, { ...setup, status: 'running', steps: [...steps.values()] })
    }
    await writeSetup(workspaceId, { ...setup, status: 'running' })

    if (payload.boxes.length > 0 && steps.get(BOXES_STEP)?.status !== 'ready') {
        await save(BOXES_STEP, { status: 'running', error: undefined })
        try {
            const made = await readBoxIds(workspaceId)
            const missing = payload.boxes.map(box => box.name).filter(name => !made.has(nameKey(name)))
            const out = missing.length > 0 ? ((await runAccountTool(ctx, 'write', workspaceId, 'create_boxes', { names: missing })) as { failed?: { name: string; error: string }[] }) : {}
            await save(BOXES_STEP, out.failed?.length ? { status: 'failed', error: out.failed.map(box => `${box.name}: ${box.error}`).join('; ') } : { status: 'ready' })
        } catch (err) {
            await save(BOXES_STEP, { status: 'failed', error: errorOf(err) })
        }
    }

    const boxIds = await readBoxIds(workspaceId)
    const { data: coworkersMade } = interrupted.size > 0 ? await selectAll(createServiceRoleClient(), 'agents', ['name', 'space_id'] as const, { workspace_id: workspaceId, kind: 'coworker' }) : { data: [] }
    const alreadyMade = (name: string, spaceId: string) => (coworkersMade ?? []).some(agent => agent.space_id === spaceId && nameKey(agent.name) === nameKey(name))

    for (const [index, coworker] of payload.coworkers.entries()) {
        const name = coworkerStep(coworker.name, index)
        if (steps.get(name)?.status === 'ready') continue
        const { box, ...args } = coworker
        const spaceId = boxIds.get(nameKey(box))
        if (!spaceId) {
            await save(name, { status: 'failed', error: `There is no Box named "${box}" in this workspace.` })
            continue
        }
        if (interrupted.has(name) && alreadyMade(coworker.name, spaceId)) {
            await save(name, { status: 'ready', error: undefined })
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

    // Last, so a template can land in a Box made above. Installing again is harmless: a template
    // already installed answers the coworkers it put there.
    for (const [index, template] of (payload.templates ?? []).entries()) {
        const name = templateStep(template.id, index)
        if (steps.get(name)?.status === 'ready') continue
        await save(name, { status: 'running', error: undefined })
        try {
            const [{ failed }] = await installOrganizationTemplates(ctx, workspaceId, [template])
            await save(name, failed.length > 0 ? { status: 'failed', error: `These coworkers were not installed: ${failed.join(', ')}.` } : { status: 'ready' })
        } catch (err) {
            await save(name, { status: 'failed', error: errorOf(err) })
        }
    }

    return finish(workspaceId, { ...setup, steps: [...steps.values()] })
}
