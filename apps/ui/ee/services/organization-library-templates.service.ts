import 'server-only'

import { brandedText, reportBestEffortFailure, slugify, type TemplateAgent } from '@rerun/contracts'
import { toJson } from '@rerun/db/json'

import { AuthorizationError } from '@/app/api/_auth/errors'
import type { Database } from '@/app/api/database.types'
import { AppError } from '@/lib/i18n/action-error'
import { copyPrivateFile, removePrivateFiles } from '@/lib/storage/private'
import { AGENT_ARCHIVE_BUCKET, archivePath, archivesFromRow, type TemplateAgentArchive } from '@/lib/templates/archives'
import { agentsFromRow } from '@/lib/templates/document'
import { readRerunLibrary, readRerunTemplate } from '@/lib/templates/rerun-library'
import { uniqueTemplateSlug } from '@/lib/templates/write'
import { UNIQUE_VIOLATION } from '@/supabase/error-codes'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import type { OrganizationContext } from './organization-context.service'
import { loadOrganizationTemplate, type StoredOrganizationTemplate } from './organization-templates.service'

const brandedFor = (ctx: OrganizationContext) => (text: string) => brandedText(text, { name: ctx.organization.name, whiteLabel: true })

function brandedAgent(agent: TemplateAgent, say: (text: string) => string): TemplateAgent {
    return {
        ...agent,
        name: say(agent.name),
        role: say(agent.role),
        description: say(agent.description),
        skills: agent.skills.map(skill => ({ ...skill, name: say(skill.name), description: say(skill.description) })),
        schedules: agent.schedules.map(schedule => ({ ...schedule, name: say(schedule.name) })),
        triggers: agent.triggers.map(trigger => ({ ...trigger, name: say(trigger.name), description: say(trigger.description) })),
    }
}

async function copyArchives(ctx: OrganizationContext, slug: string, archives: TemplateAgentArchive[]): Promise<TemplateAgentArchive[]> {
    const copies = archives.map(archive => ({ ...archive, path: archivePath(slug, archive.agentKey) }))
    const results = await Promise.allSettled(archives.map((archive, index) => copyPrivateFile(ctx.supabase, AGENT_ARCHIVE_BUCKET, archive.path, copies[index].path)))
    const failed = results.find(result => result.status === 'rejected')
    if (failed) {
        await dropArchives(
            ctx,
            copies.filter((_, index) => results[index].status === 'fulfilled')
        )
        throw failed.reason
    }
    return copies
}

async function dropArchives(ctx: OrganizationContext, archives: TemplateAgentArchive[]): Promise<void> {
    await removePrivateFiles(
        ctx.supabase,
        AGENT_ARCHIVE_BUCKET,
        archives.map(archive => archive.path)
    ).catch(err => reportBestEffortFailure(err, 'copied template archive not removed'))
}

// A template of Rerun's library becomes one of the organization's: its own row and its own files, so what
// Rerun changes or takes down later never reaches it. Once per organization.
export async function addLibraryTemplate(ctx: OrganizationContext, libraryTemplateId: string): Promise<StoredOrganizationTemplate> {
    const source = await readRerunTemplate(libraryTemplateId)
    if (!source) throw new AuthorizationError('templateNotFoundDot')
    const archives = archivesFromRow.parse(source.agent_archives)
    if (archives.length === 0) throw new AppError('templateHasNoCoworker', { title: source.title })

    const { data: already, error: unread } = await selectMaybeSingle(ctx.supabase, 'templates', ['id'] as const, { organization_id: ctx.organization.id, origin_template_id: source.id })
    if (unread) throw new Error(unread.message)
    if (already) throw new AppError('templateAlreadyAdded')

    const say = brandedFor(ctx)
    const slug = await uniqueTemplateSlug(ctx.supabase, slugify(`${ctx.organization.slug} ${source.slug}`, { maxLength: 60 }) || `${ctx.organization.slug}-template`)
    const copies = await copyArchives(ctx, slug, archives)
    const { data: created, error } = await ctx.supabase
        .from('templates')
        .insert<Database['public']['Tables']['templates']['Insert']>({
            slug,
            title: say(source.title),
            tagline: say(source.tagline),
            long_description: say(source.long_description),
            category: source.category,
            tags: source.tags,
            connectors: source.connectors,
            setup_minutes: source.setup_minutes,
            agents: toJson(agentsFromRow.parse(source.agents).map(agent => brandedAgent(agent, say))),
            agent_archives: toJson(copies),
            status: 'published',
            published_at: new Date().toISOString(),
            pricing_model: 'free',
            show_in_library: false,
            show_in_marketplace: false,
            organization_id: ctx.organization.id,
            organization_reach: 'internal',
            origin_template_id: source.id,
        })
        .select('id')
        .single()
    if (error) {
        await dropArchives(ctx, copies)
        // A second click got there first.
        if (error.code === UNIQUE_VIOLATION) throw new AppError('templateAlreadyAdded')
        throw new Error(error.message)
    }
    return loadOrganizationTemplate(ctx, created.id)
}

// The library as the organization API reads it: under the organization's name, with the copy already made.
export async function listLibraryTemplates(ctx: OrganizationContext) {
    const [library, { data: copies, error }] = await Promise.all([readRerunLibrary(), selectMany(ctx.supabase, 'templates', ['id', 'origin_template_id'] as const, { organization_id: ctx.organization.id })])
    if (error) throw new Error(error.message)
    const say = brandedFor(ctx)
    return library.map(template => ({
        id: template.id,
        name: say(template.title),
        description: say(template.tagline),
        category: template.category,
        coworkers: template.agents.map(agent => ({ name: say(agent.name), role: say(agent.role) })),
        templateId: copies?.find(copy => copy.origin_template_id === template.id)?.id ?? null,
    }))
}
