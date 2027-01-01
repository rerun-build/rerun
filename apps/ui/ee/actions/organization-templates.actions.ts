'use server'

import { INSTALL_WORKSPACES_MAX, organizationTemplateReachSchema, templateDescriptionSchema, templateKeepOffSchema, templateNameSchema, type OrganizationTemplateReach, type TemplateKeepOff } from '@rerun/contracts'
import { z } from 'zod'

import { requireActiveOrganization, requireOrganizationContext, requireOrganizationTemplateAuthor, requireOrganizationWorkspace, type OrganizationContext } from '@/ee/services/organization-context.service'
import { loadConsoleTemplates, type OrganizationTemplates } from '@/ee/services/organization-console-templates.service'
import { addLibraryTemplate } from '@/ee/services/organization-library-templates.service'
import { startTemplateInstalls } from '@/ee/services/organization-template-installs.service'
import { createOrganizationTemplate, deleteOrganizationTemplate, installOrganizationTemplates, recaptureOrganizationTemplate, updateOrganizationTemplate } from '@/ee/services/organization-templates.service'
import { AppError, failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { captureSetupSchema, listCaptureSources, planCapture, type AgentCapturePlan, type CaptureSourceSpace } from '@/lib/templates/capture'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const workspaceIdSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const templateIdSchema = z.guid()
const selectionsSchema = z
    .array(z.object({ agentRowId: z.guid(), exclude: z.array(z.string()).default([]), setup: captureSetupSchema.optional() }))
    .min(1, 'selectAtLeastOneCoworker')
    .max(20)
// The Chief of Staff's install instructions, null for none: left out by a capture that does not ask.
const chiefOfStaffInstallSchema = z.string().max(20_000).nullable().optional()
const planSchema = z.object({ workspaceId: workspaceIdSchema, spaceId: z.guid(), agentIds: z.array(z.guid()).min(1, 'selectAtLeastOneCoworker').max(20) })

export async function listOrganizationTemplatesAction(): Promise<Result<OrganizationTemplates>> {
    try {
        return { ok: true, ...(await loadConsoleTemplates(await requireOrganizationContext())) }
    } catch (err) {
        return failureOf(err)
    }
}

export async function setOrganizationTemplateReachAction(templateId: string, reach: OrganizationTemplateReach): Promise<Result> {
    try {
        await updateOrganizationTemplate(await requireActiveOrganization(), templateIdSchema.parse(templateId), { reach: organizationTemplateReachSchema.parse(reach) })
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

const templateTextsSchema = z.object({ name: templateNameSchema, description: templateDescriptionSchema })

export async function updateOrganizationTemplateAction(templateId: string, texts: z.input<typeof templateTextsSchema>): Promise<Result> {
    try {
        await updateOrganizationTemplate(await requireActiveOrganization(), templateIdSchema.parse(templateId), templateTextsSchema.parse(texts))
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

export async function addLibraryTemplateAction(libraryTemplateId: string): Promise<Result> {
    try {
        await addLibraryTemplate(await requireActiveOrganization(), templateIdSchema.parse(libraryTemplateId))
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

export async function deleteOrganizationTemplateAction(templateId: string): Promise<Result> {
    try {
        await deleteOrganizationTemplate(await requireActiveOrganization(), templateIdSchema.parse(templateId))
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

// The capture of the console: the coworkers of one of the organization's workspaces.
export async function listOrganizationCaptureSourcesAction(workspaceId: number): Promise<Result<{ spaces: CaptureSourceSpace[] }>> {
    try {
        const ctx = await requireActiveOrganization()
        await requireOrganizationWorkspace(ctx, workspaceIdSchema.parse(workspaceId))
        return { ok: true, spaces: await listCaptureSources(ctx.supabase, workspaceId) }
    } catch (err) {
        return failureOf(err)
    }
}

// A Box of another workspace answers like one that does not exist.
async function assertSpaceOf(ctx: OrganizationContext, workspaceId: number, spaceId: string): Promise<void> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const { data: space } = await selectMaybeSingle(ctx.supabase, 'spaces', ['id'] as const, { id: spaceId, workspace_id: workspaceId })
    if (!space) throw new AppError('boxNotFound')
}

export async function planOrganizationCaptureAction(input: { workspaceId: number; spaceId: string; agentIds: string[] }): Promise<Result<{ plans: AgentCapturePlan[] }>> {
    try {
        const ctx = await requireActiveOrganization()
        const { workspaceId, spaceId, agentIds } = planSchema.parse(input)
        await assertSpaceOf(ctx, workspaceId, spaceId)
        return { ok: true, plans: await planCapture(ctx.supabase, spaceId, agentIds) }
    } catch (err) {
        return failureOf(err)
    }
}

const newTemplateSchema = z.object({ name: templateNameSchema, description: templateDescriptionSchema.default(''), workspaceId: workspaceIdSchema, selections: selectionsSchema, chiefOfStaffInstall: chiefOfStaffInstallSchema })

export async function createOrganizationTemplateAction(input: z.input<typeof newTemplateSchema>): Promise<Result<{ captured: number; warnings: string[] }>> {
    try {
        const ctx = await requireActiveOrganization()
        const { name, description, workspaceId, selections, chiefOfStaffInstall } = newTemplateSchema.parse(input)
        const created = await createOrganizationTemplate(ctx, { name, description, reach: { kind: 'internal' }, capture: { workspaceId, selections }, chiefOfStaffInstall })
        return { ok: true, captured: created.coworkers.length, warnings: created.warnings }
    } catch (err) {
        return failureOf(err, 'captureCoworkersFailed')
    }
}

export async function recaptureOrganizationTemplateAction(templateId: string, input: { selections: z.input<typeof selectionsSchema>; chiefOfStaffInstall?: string | null }): Promise<Result<{ captured: number; warnings: string[] }>> {
    try {
        const ctx = await requireActiveOrganization()
        const recaptured = await recaptureOrganizationTemplate(ctx, templateIdSchema.parse(templateId), { selections: selectionsSchema.parse(input.selections), chiefOfStaffInstall: chiefOfStaffInstallSchema.parse(input.chiefOfStaffInstall) })
        return { ok: true, captured: recaptured.coworkers.length, warnings: recaptured.warnings }
    } catch (err) {
        return failureOf(err, 'captureCoworkersFailed')
    }
}

// `keepOff` applies to every template picked.
export async function installOrganizationTemplatesAction(workspaceId: number, templateIds: string[], keepOff: TemplateKeepOff = {}): Promise<Result<{ installed: number; missing: string[] }>> {
    try {
        const ctx = await requireActiveOrganization()
        const ids = z.array(templateIdSchema).min(1).max(20).parse(templateIds)
        const kept = templateKeepOffSchema.parse(keepOff)
        const installed = await installOrganizationTemplates(
            ctx,
            workspaceIdSchema.parse(workspaceId),
            ids.map(id => ({ id, ...kept }))
        )
        // A template already there answers the coworkers it put in before: none of them is new.
        const added = installed.filter(template => !template.alreadyInstalled)
        return { ok: true, installed: added.reduce((sum, template) => sum + template.coworkerIds.length, 0), missing: installed.flatMap(({ failed }) => failed) }
    } catch (err) {
        return failureOf(err, 'importTemplateFailed')
    }
}

// One template in several clients, in the background: each client's row of the page says where it stands.
export async function installTemplateInClientsAction(templateId: string, workspaceIds: number[], keepOff: TemplateKeepOff = {}): Promise<Result> {
    try {
        const ctx = await requireActiveOrganization()
        await startTemplateInstalls(ctx, templateIdSchema.parse(templateId), z.array(workspaceIdSchema).min(1).max(INSTALL_WORKSPACES_MAX).parse(workspaceIds), templateKeepOffSchema.parse(keepOff))
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'importTemplateFailed')
    }
}

// « Save as template » in the workspace open, for the organization's team: the same capture, sourced
// from this workspace, filed under the organization and kept to its team until the console offers it.
// Started from one coworker: its Box, with that coworker alone.
export async function listWorkspaceCaptureSourcesAction(agentId: string): Promise<Result<{ spaces: CaptureSourceSpace[] }>> {
    try {
        const { ctx, workspaceId } = await requireOrganizationTemplateAuthor()
        const id = z.guid().parse(agentId)
        const spaces = (await listCaptureSources(ctx.supabase, workspaceId)).flatMap(space => {
            const agents = space.agents.filter(agent => agent.id === id)
            return agents.length > 0 ? [{ ...space, agents }] : []
        })
        return { ok: true, spaces }
    } catch (err) {
        return failureOf(err)
    }
}

export async function planWorkspaceCaptureAction(input: { spaceId: string; agentIds: string[] }): Promise<Result<{ plans: AgentCapturePlan[] }>> {
    try {
        const { ctx, workspaceId } = await requireOrganizationTemplateAuthor()
        const { spaceId, agentIds } = planSchema.omit({ workspaceId: true }).parse(input)
        await assertSpaceOf(ctx, workspaceId, spaceId)
        return { ok: true, plans: await planCapture(ctx.supabase, spaceId, agentIds) }
    } catch (err) {
        return failureOf(err)
    }
}

const savedTemplateSchema = newTemplateSchema.omit({ workspaceId: true, chiefOfStaffInstall: true })

export async function saveWorkspaceTemplateAction(input: z.input<typeof savedTemplateSchema>): Promise<Result<{ captured: number; warnings: string[] }>> {
    try {
        const { ctx, workspaceId } = await requireOrganizationTemplateAuthor()
        const { name, description, selections } = savedTemplateSchema.parse(input)
        const created = await createOrganizationTemplate(ctx, { name, description, reach: { kind: 'internal' }, capture: { workspaceId, selections } })
        return { ok: true, captured: created.coworkers.length, warnings: created.warnings }
    } catch (err) {
        return failureOf(err, 'captureCoworkersFailed')
    }
}

// Whether « Save as template » shows: only to the organization's team.
export async function canSaveWorkspaceTemplateAction(): Promise<boolean> {
    try {
        await requireOrganizationTemplateAuthor()
        return true
    } catch {
        return false
    }
}
