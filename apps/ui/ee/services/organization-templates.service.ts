import 'server-only'

import { defaultExcludedPaths, type CreateOrganizationTemplateInput, type OrganizationTemplate, type OrganizationTemplateReach, type TemplateAgent, reportBestEffortFailure, slugify, type TemplateKeepOff } from '@rerun/contracts'

import { AuthorizationError } from '@/app/api/_auth/errors'
import type { Database } from '@/app/api/database.types'
import type { ConsoleTemplate, ConsoleWorkspace } from '@/ee/components/organization/types'
import { runAccountTool, staffActor } from '@/ee/lib/organization-api/workspace-tools'
import { AppError } from '@/lib/i18n/action-error'
import { AGENT_ARCHIVE_BUCKET, archivesFromRow } from '@/lib/templates/archives'
import { captureAgents, planCapture, type CaptureSelection, type CaptureOutcome } from '@/lib/templates/capture'
import { agentsFromRow } from '@/lib/templates/document'
import { installTemplate } from '@/lib/templates/install'
import { assertTemplateInstallable } from '@/lib/templates/install-guard'
import { reachOfRow, reachToRow } from '@/lib/templates/organization-reach'
import { uniqueTemplateSlug } from '@/lib/templates/write'
import { removePrivateFiles } from '@/lib/storage/private'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { requireOrganizationWorkspace, readOrganizationWorkspaces, type OrganizationContext } from './organization-context.service'
import { joinOrganizationWorkspaceAsStaff } from './organization-staff.service'

// An organization's own templates: captured from its coworkers, neither reviewed nor priced, offered to
// the workspaces it chooses. A row of `templates` that never shows in Rerun's catalogue: published so it
// installs, out of the library and the marketplace, owned by the organization rather than by a person.

type TemplateUpdate = Database['public']['Tables']['templates']['Update']

const COLUMNS = ['id', 'slug', 'title', 'tagline', 'agents', 'agent_archives', 'source_workspace_id', 'organization_id', 'organization_reach', 'organization_workspace_ids', 'chief_of_staff_install', 'updated_at'] as const

// What the console and the API both start from: the API answers a part of it, the console draws its board.
// `chiefOfStaffInstall`: what the Chief of Staff of a workspace it is installed in is told to do first, or null.
export type StoredOrganizationTemplate = Omit<OrganizationTemplate, 'coworkers'> & { slug: string; coworkers: TemplateAgent[]; chiefOfStaffInstall: string | null }

// Coworkers named by their row ids, captured with what the capture would leave out on its own, or
// with the choices a person made in the capture dialog.
type TemplateCoworkers = { selections: CaptureSelection[] } | { coworkerIds: string[] }
export type TemplateCapture = TemplateCoworkers & { workspaceId: number }

// The answer of the capture review for the Chief of Staff: left out, the template keeps the one it has.
type ChiefOfStaffInstall = { chiefOfStaffInstall?: string | null }

const chiefOfStaffInstallColumn = ({ chiefOfStaffInstall }: ChiefOfStaffInstall): TemplateUpdate => (chiefOfStaffInstall === undefined ? {} : { chief_of_staff_install: chiefOfStaffInstall?.trim() || null })

export function toApiTemplate({ id, name, description, coworkers, sourceWorkspaceId, reach, installCount, capturedAt }: StoredOrganizationTemplate): OrganizationTemplate {
    return { id, name, description, coworkers: coworkers.map(coworker => ({ name: coworker.name, role: coworker.role })), sourceWorkspaceId, reach, installCount, capturedAt }
}

async function installCounts(ctx: OrganizationContext, templateIds: string[]): Promise<Map<string, number>> {
    if (!templateIds.length) return new Map()
    const { data } = await selectAll(ctx.supabase, 'agents', ['template_id', 'workspace_id'] as const, { template_id: templateIds })
    const workspaces = new Map<string, Set<number>>()
    for (const row of data ?? []) if (row.template_id) workspaces.set(row.template_id, (workspaces.get(row.template_id) ?? new Set()).add(row.workspace_id))
    return new Map([...workspaces].map(([id, set]) => [id, set.size]))
}

type Row = Pick<Database['public']['Tables']['templates']['Row'], (typeof COLUMNS)[number]>

// The last capture, not the last edit: a rename or a new reach leaves it as it was.
function capturedAtOf(row: Row): string {
    const dates = archivesFromRow.parse(row.agent_archives).map(archive => archive.capturedAt)
    return dates.length > 0 ? dates.reduce((latest, date) => (date > latest ? date : latest)) : row.updated_at
}

function toStored(row: Row, installs: Map<string, number>, liveWorkspaceIds: ReadonlySet<number>): StoredOrganizationTemplate {
    return {
        id: row.id,
        slug: row.slug,
        name: row.title,
        description: row.tagline ?? '',
        coworkers: agentsFromRow.parse(row.agents),
        sourceWorkspaceId: row.source_workspace_id,
        reach: reachOfRow(row, liveWorkspaceIds),
        installCount: installs.get(row.id) ?? 0,
        capturedAt: capturedAtOf(row),
        chiefOfStaffInstall: row.chief_of_staff_install,
    }
}

async function liveWorkspaceIds(ctx: OrganizationContext): Promise<Set<number>> {
    return new Set((await readOrganizationWorkspaces(ctx)).map(workspace => workspace.id))
}

export async function listOrganizationTemplates(ctx: OrganizationContext): Promise<StoredOrganizationTemplate[]> {
    const { data, error } = await selectMany(ctx.supabase, 'templates', COLUMNS, { organization_id: ctx.organization.id }, { column: 'created_at' })
    if (error) throw new Error(error.message)
    const [installs, live] = await Promise.all([
        installCounts(
            ctx,
            (data ?? []).map(row => row.id)
        ),
        liveWorkspaceIds(ctx),
    ])
    return (data ?? []).map(row => toStored(row, installs, live))
}

// Another organization's template answers like one that does not exist.
async function requireTemplate(ctx: OrganizationContext, templateId: string): Promise<Row> {
    const { data } = await selectMaybeSingle(ctx.supabase, 'templates', COLUMNS, { id: templateId, organization_id: ctx.organization.id })
    if (!data) throw new AuthorizationError('templateNotFoundDot')
    return data
}

export async function loadOrganizationTemplate(ctx: OrganizationContext, templateId: string): Promise<StoredOrganizationTemplate> {
    const row = await requireTemplate(ctx, templateId)
    const [installs, live] = await Promise.all([installCounts(ctx, [row.id]), liveWorkspaceIds(ctx)])
    return toStored(row, installs, live)
}

// A list names workspaces of this organization only.
async function assertReach(ctx: OrganizationContext, reach: OrganizationTemplateReach): Promise<void> {
    if (reach.kind !== 'chosen') return
    const ours = await liveWorkspaceIds(ctx)
    if (reach.workspaceIds.some(id => !ours.has(id))) throw new AuthorizationError('workspaceNotFound')
}

// The coworkers to capture, grouped by the Box they sit in: a capture reads one Box at a time.
async function selectionsBySpace(ctx: OrganizationContext, capture: TemplateCapture): Promise<Map<string, CaptureSelection[]>> {
    await requireOrganizationWorkspace(ctx, capture.workspaceId)
    const ids = 'selections' in capture ? capture.selections.map(selection => selection.agentRowId) : capture.coworkerIds
    const { data: agents } = await selectMany(ctx.supabase, 'agents', ['id', 'space_id', 'engine_agent_id'] as const, { id: ids, workspace_id: capture.workspaceId, kind: 'coworker' })
    if (!agents || agents.length !== new Set(ids).size || agents.some(agent => !agent.space_id || !agent.engine_agent_id)) throw new AppError('coworkerNotFound')

    const bySpace = new Map<string, CaptureSelection[]>()
    for (const agent of agents) {
        const space = agent.space_id as string
        const chosen = 'selections' in capture ? capture.selections.find(selection => selection.agentRowId === agent.id) : undefined
        bySpace.set(space, [...(bySpace.get(space) ?? []), chosen ?? { agentRowId: agent.id, exclude: [] }])
    }
    if ('coworkerIds' in capture) {
        for (const [space, selections] of bySpace) {
            const plans = await planCapture(
                ctx.supabase,
                space,
                selections.map(selection => selection.agentRowId)
            )
            bySpace.set(
                space,
                selections.map(selection => {
                    const plan = plans.find(candidate => candidate.agentRowId === selection.agentRowId)
                    return { ...selection, exclude: plan ? defaultExcludedPaths(plan) : [] }
                })
            )
        }
    }
    return bySpace
}

// The whole template becomes what is captured now: a first Box replaces it, the next ones add to it.
async function captureInto(ctx: OrganizationContext, slug: string, bySpace: Map<string, CaptureSelection[]>): Promise<CaptureOutcome> {
    const outcome: CaptureOutcome = { captured: 0, warnings: [] }
    let first = true
    for (const [space, selections] of bySpace) {
        const { captured, warnings } = await captureAgents(ctx.supabase, slug, space, selections, { replace: first })
        outcome.captured += captured
        outcome.warnings.push(...warnings)
        first = false
    }
    return outcome
}

export async function createOrganizationTemplate(ctx: OrganizationContext, input: Omit<CreateOrganizationTemplateInput, 'coworkerIds' | 'workspaceId'> & { capture: TemplateCapture } & ChiefOfStaffInstall): Promise<StoredOrganizationTemplate & { warnings: string[] }> {
    await assertReach(ctx, input.reach)
    const bySpace = await selectionsBySpace(ctx, input.capture)

    const slug = await uniqueTemplateSlug(ctx.supabase, slugify(`${ctx.organization.slug} ${input.name}`, { maxLength: 60 }) || `${ctx.organization.slug}-template`)
    // Internal until its coworkers are in: a client never finds it half made.
    const { data: created, error } = await ctx.supabase
        .from('templates')
        .insert<Database['public']['Tables']['templates']['Insert']>({
            slug,
            title: input.name,
            tagline: input.description,
            status: 'published',
            published_at: new Date().toISOString(),
            pricing_model: 'free',
            show_in_library: false,
            show_in_marketplace: false,
            organization_id: ctx.organization.id,
            organization_reach: 'internal',
            source_workspace_id: input.capture.workspaceId,
            ...chiefOfStaffInstallColumn(input),
        })
        .select('id')
        .single()
    if (error) throw new Error(error.message)

    try {
        const { warnings } = await captureInto(ctx, slug, bySpace)
        await writeTemplate(ctx, created.id, reachToRow(input.reach))
        return { ...(await loadOrganizationTemplate(ctx, created.id)), warnings }
    } catch (err) {
        await deleteOrganizationTemplate(ctx, created.id).catch(err => reportBestEffortFailure(err, 'organization template not deleted'))
        throw err
    }
}

// Replaces what the template holds: the coworkers installed from it before keep what they got.
export async function recaptureOrganizationTemplate(ctx: OrganizationContext, templateId: string, capture: TemplateCoworkers & { workspaceId?: number } & ChiefOfStaffInstall): Promise<StoredOrganizationTemplate & { warnings: string[] }> {
    const row = await requireTemplate(ctx, templateId)
    const workspaceId = capture.workspaceId ?? row.source_workspace_id
    if (!workspaceId) throw new AuthorizationError('workspaceNotFound')
    const { warnings } = await captureInto(ctx, row.slug, await selectionsBySpace(ctx, { ...capture, workspaceId }))
    await writeTemplate(ctx, row.id, { source_workspace_id: workspaceId, ...chiefOfStaffInstallColumn(capture) })
    return { ...(await loadOrganizationTemplate(ctx, row.id)), warnings }
}

async function writeTemplate(ctx: OrganizationContext, templateId: string, patch: TemplateUpdate): Promise<void> {
    const { error } = await ctx.supabase
        .from('templates')
        .update<TemplateUpdate>({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', templateId)
        .eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
}

export async function updateOrganizationTemplate(ctx: OrganizationContext, templateId: string, patch: { name?: string; description?: string; reach?: OrganizationTemplateReach }): Promise<StoredOrganizationTemplate> {
    const row = await requireTemplate(ctx, templateId)
    if (patch.reach) await assertReach(ctx, patch.reach)
    await writeTemplate(ctx, row.id, {
        ...(patch.name !== undefined ? { title: patch.name } : {}),
        ...(patch.description !== undefined ? { tagline: patch.description } : {}),
        ...(patch.reach ? reachToRow(patch.reach) : {}),
    })
    return loadOrganizationTemplate(ctx, row.id)
}

// The coworkers installed from it stay: an installation is a copy.
export async function deleteOrganizationTemplate(ctx: OrganizationContext, templateId: string): Promise<void> {
    const row = await requireTemplate(ctx, templateId)
    const { error } = await ctx.supabase.from('templates').delete().eq('id', row.id).eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
    await removePrivateFiles(
        ctx.supabase,
        AGENT_ARCHIVE_BUCKET,
        archivesFromRow.parse(row.agent_archives).map(entry => entry.path)
    ).catch(err => reportBestEffortFailure(err, 'template archive not removed'))
}

export type InstalledTemplate = { templateId: string; coworkerIds: string[]; alreadyInstalled: boolean }

// The Box named, else the workspace's first, else one made for it: a workspace may have none yet.
async function boxFor(ctx: OrganizationContext, workspaceId: number, name: string | undefined, fallbackName: string): Promise<string> {
    const { data: spaces } = await selectMany(ctx.supabase, 'spaces', ['id', 'name'] as const, { workspace_id: workspaceId }, { column: 'created_at' })
    if (name) {
        const named = spaces?.find(space => space.name?.trim().toLowerCase() === name.trim().toLowerCase())
        if (named) return named.id
        throw new AppError('boxNotFound')
    }
    if (spaces?.[0]) return spaces[0].id
    await runAccountTool(ctx, 'write', workspaceId, 'create_boxes', { names: [fallbackName] })
    const { data: made } = await selectMany(ctx.supabase, 'spaces', ['id'] as const, { workspace_id: workspaceId }, { column: 'created_at' }, 1)
    if (!made?.[0]) throw new AppError('boxNotFound')
    return made[0].id
}

// Installed by the organization's team, which installs any of its templates in any of its workspaces.
export async function installOrganizationTemplates(ctx: OrganizationContext, workspaceId: number, templates: ({ id: string; box?: string } & TemplateKeepOff)[]): Promise<InstalledTemplate[]> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const rows = await Promise.all(templates.map(template => requireTemplate(ctx, template.id)))
    await joinOrganizationWorkspaceAsStaff(ctx, workspaceId)
    const actor = staffActor(ctx, workspaceId)

    const installed: InstalledTemplate[] = []
    for (const [index, row] of rows.entries()) {
        await assertTemplateInstallable(ctx.supabase, row.slug, { workspaceId, userId: ctx.userId, isPlatformAdmin: false, organizationStaff: true })
        const spaceId = await boxFor(ctx, workspaceId, templates[index].box, row.title)
        const { keepRoutinesOff, keepWebhooksOff } = templates[index]
        const outcome = await installTemplate(ctx.supabase, row.slug, { workspaceId, spaceId, actor, keepRoutinesOff, keepWebhooksOff })
        if (outcome.failed.length > 0 && outcome.agentIds.length === 0) throw new Error(outcome.failed.map(failure => `${failure.name}: ${failure.error}`).join('. '))
        installed.push({ templateId: row.id, coworkerIds: outcome.agentIds, alreadyInstalled: outcome.alreadyInstalled })
    }
    return installed
}

export type TemplateWorkspace = Pick<ConsoleWorkspace, 'id' | 'name' | 'iconUrl' | 'coworkerCount'>

// What the console's Templates page reads: the templates, and the workspaces they can be offered to
// or captured from.
export type OrganizationTemplates = { templates: ConsoleTemplate[]; workspaces: TemplateWorkspace[] }

export async function templateWorkspaces(ctx: OrganizationContext): Promise<TemplateWorkspace[]> {
    const workspaces = await readOrganizationWorkspaces(ctx)
    const { data: coworkers } = await selectAll(ctx.supabase, 'agents', ['workspace_id'] as const, { workspace_id: workspaces.map(workspace => workspace.id), kind: 'coworker' })
    const counts = new Map<number, number>()
    for (const { workspace_id } of coworkers ?? []) counts.set(workspace_id, (counts.get(workspace_id) ?? 0) + 1)
    return workspaces.map(workspace => ({ id: workspace.id, name: workspace.name?.trim() || '', iconUrl: workspace.icon_url, coworkerCount: counts.get(workspace.id) ?? 0 }))
}

function toConsoleTemplate(template: StoredOrganizationTemplate, workspaces: TemplateWorkspace[]): ConsoleTemplate {
    const source = workspaces.find(workspace => workspace.id === template.sourceWorkspaceId)
    return {
        id: template.id,
        name: template.name,
        description: template.description,
        coworkers: template.coworkers.map(coworker => ({ id: coworker.key, name: coworker.name, look: coworker.look ?? null })),
        source: source ? { id: source.id, name: source.name } : null,
        reach: template.reach,
        installCount: template.installCount,
        capturedAt: template.capturedAt,
        chiefOfStaffInstall: template.chiefOfStaffInstall,
    }
}

export async function loadConsoleTemplates(ctx: OrganizationContext): Promise<OrganizationTemplates> {
    const [templates, workspaces] = await Promise.all([listOrganizationTemplates(ctx), templateWorkspaces(ctx)])
    return { templates: templates.map(template => toConsoleTemplate(template, workspaces)), workspaces }
}

// The templates the team picks from to install somewhere.
export async function pickableTemplates(ctx: OrganizationContext): Promise<Pick<ConsoleTemplate, 'id' | 'name' | 'description' | 'coworkers'>[]> {
    return (await listOrganizationTemplates(ctx))
        .filter(template => template.coworkers.length > 0)
        .map(template => {
            const { id, name, description, coworkers } = toConsoleTemplate(template, [])
            return { id, name, description, coworkers }
        })
}
