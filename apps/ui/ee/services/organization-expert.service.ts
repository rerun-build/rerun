import 'server-only'

import { BANNER_ILLUSTRATIONS, bannerUrl } from '@rerun/ui/banners'
import { BUDGET_OPTIONS, EXPERT_AVAILABILITIES, LANGUAGE_OPTIONS, nullIfEmpty, SKILL_OPTIONS, slugifyExpertName, type ExpertType } from '@rerun/ui/experts/options'
import { EXPERT_PROFILE_LIMITS, expertLinkOf, expertLinks, expertVideoUrl, legacyLinkColumns, parseExpertProjects } from '@rerun/ui/experts/profile'
import { z } from 'zod'

import type { Database } from '@/app/api/database.types'
import { expertPlanOf, missingExpertDetails, type ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import { freeExpertSlug } from '@/lib/experts/slug'
import { AppError } from '@/lib/i18n/action-error'
import { revalidateLanding } from '@/lib/landing-revalidate'
import { UNIQUE_VIOLATION } from '@/supabase/error-codes'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { isHostedOrganizationImage } from './organization-coworker-images.service'
import type { OrganizationContext } from './organization-context.service'

type ExpertInsert = Database['public']['Tables']['experts']['Insert']
type ExpertUpdate = Database['public']['Tables']['experts']['Update']

const EXPERT_COLUMNS = ['id', 'slug', 'status', 'submitted_at', 'name', 'headline', 'type', 'location', 'bio', 'budget', 'availability', 'avatar_url', 'banner_url', 'video_url', 'projects', 'skills', 'languages', 'links', 'x_url', 'linkedin_url', 'github_url', 'website_url'] as const
type ExpertRow = Pick<Database['public']['Tables']['experts']['Row'], (typeof EXPERT_COLUMNS)[number]>

const FIRST_COVER = 'blue-glass-bloom.webp'

const LIMITS = EXPERT_PROFILE_LIMITS
const text = (max: number) => z.string().trim().max(max)

const projectSchema = z.strictObject({
    id: z.string().regex(/^[\w-]{1,64}$/),
    imageUrl: z.string().max(1000),
    title: text(LIMITS.projectTitle).min(1),
    line: text(LIMITS.projectLine),
})

// One window of the page saves what it holds and leaves the rest of the profile alone.
const patchSchema = z
    .strictObject({
        name: text(LIMITS.name)
            .min(1)
            .refine(value => !/[<>]/.test(value)),
        headline: text(LIMITS.headline),
        location: text(LIMITS.location),
        type: z.enum(['studio', 'freelancer']),
        useOrganizationLogo: z.literal(true),
        coverUrl: z.string().max(1000),
        videoUrl: z.string().max(LIMITS.link),
        bio: text(LIMITS.bio),
        projects: z.array(projectSchema).max(LIMITS.projects),
        skills: z.array(z.string().max(80)).max(SKILL_OPTIONS.length),
        languages: z.array(z.string().max(80)).max(LANGUAGE_OPTIONS.length),
        budget: z.union([z.literal(''), z.enum(BUDGET_OPTIONS)]),
        availability: z.enum(EXPERT_AVAILABILITIES),
        links: z.array(z.string().max(LIMITS.link)).max(LIMITS.links),
    })
    .partial()

export type ExpertPatch = z.infer<typeof patchSchema>

async function readExpertRow({ supabase, organization }: OrganizationContext): Promise<ExpertRow | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'experts', EXPERT_COLUMNS, { organization_id: organization.id })
    if (error) throw new Error(`Could not read the expert profile of organization ${organization.id}: ${error.message}`)
    return data
}

// What an organization already says of itself, before it writes anything here.
function firstProfile({ organization }: OrganizationContext, kind: string | null) {
    const type: ExpertType = kind === 'freelancer' || kind === 'consultant' ? 'freelancer' : 'studio'
    return { name: organization.name.slice(0, LIMITS.name), type, banner_url: bannerUrl(FIRST_COVER) }
}

function profileOf(row: ExpertRow, organizationLogo: string | null) {
    return {
        slug: row.slug,
        status: row.status === 'published' || row.status === 'declined' ? row.status : 'draft',
        submittedAt: row.submitted_at,
        name: row.name,
        headline: row.headline ?? '',
        type: row.type,
        location: row.location ?? '',
        logoUrl: row.avatar_url ?? organizationLogo,
        ownLogo: row.avatar_url !== null,
        coverUrl: row.banner_url,
        videoUrl: row.video_url,
        bio: row.bio ?? '',
        projects: parseExpertProjects(row.projects),
        skills: row.skills,
        languages: row.languages,
        budget: row.budget,
        availability: row.availability,
        links: expertLinks({ links: row.links, xUrl: row.x_url, linkedinUrl: row.linkedin_url, githubUrl: row.github_url, websiteUrl: row.website_url }).map(link => link.href),
    } satisfies Omit<ExpertProfile, 'plan' | 'planStartsAt'>
}

async function readOrganizationSide({ supabase, organization }: OrganizationContext) {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['expert_listing_manual', 'org_kind'] as const, { id: organization.id })
    if (error || !data) throw new Error(`Could not read organization ${organization.id}: ${error?.message ?? 'not found'}`)
    return data
}

export async function loadOrganizationExpert(ctx: OrganizationContext): Promise<ExpertProfile> {
    const { organization } = ctx
    const [row, side] = await Promise.all([readExpertRow(ctx), readOrganizationSide(ctx)])
    const plan = expertPlanOf(organization, side.expert_listing_manual)
    const planStartsAt = plan === 'trial' && !organization.cancel_at ? organization.trial_ends_at : null
    if (row) return { ...profileOf(row, organization.icon_url), plan, planStartsAt }

    const { name, type, banner_url } = firstProfile(ctx, side.org_kind)
    return {
        slug: null,
        status: 'draft',
        submittedAt: null,
        plan,
        planStartsAt,
        name,
        headline: '',
        type,
        location: '',
        logoUrl: organization.icon_url,
        ownLogo: false,
        coverUrl: banner_url,
        videoUrl: null,
        bio: '',
        projects: [],
        skills: [],
        languages: [],
        budget: null,
        availability: 'available',
        links: [],
    }
}

// A picture of a profile is one of ours: the page never loads an address someone else holds.
function checkPictures({ supabase, organization }: OrganizationContext, row: ExpertRow | null, patch: ExpertPatch): void {
    const { coverUrl, projects } = patch
    const isKnownCover = (url: string) => url === row?.banner_url || BANNER_ILLUSTRATIONS.some(banner => banner.url === url) || isHostedOrganizationImage(supabase, organization.id, 'expert-cover', url)
    if (coverUrl !== undefined && !isKnownCover(coverUrl)) throw new AppError('invalidRequest')

    const kept = new Set(parseExpertProjects(row?.projects).map(project => project.imageUrl))
    const isKnownPicture = (url: string) => kept.has(url) || isHostedOrganizationImage(supabase, organization.id, 'expert-work', url)
    if (projects?.some(project => !isKnownPicture(project.imageUrl))) throw new AppError('invalidRequest')
}

function linkColumns(raw: string[]): Pick<ExpertUpdate, 'links' | 'x_url' | 'linkedin_url' | 'github_url' | 'website_url'> {
    const links = raw.filter(value => value.trim()).map(value => {
        const link = expertLinkOf(value)
        if (!link) throw new AppError('expertLinkInvalid')
        return link.href
    })
    const unique = [...new Set(links)]
    return { links: unique, ...legacyLinkColumns(unique) }
}

function videoColumn(raw: string): string | null {
    if (!raw.trim()) return null
    const url = expertVideoUrl(raw)
    if (!url) throw new AppError('expertVideoInvalid')
    return url
}

// A value the lists no longer carry stays on the profile that already holds it.
function knownValues(values: string[], options: readonly string[], current: string[] | null): string[] {
    return [...new Set(values)].filter(value => options.includes(value) || current?.includes(value))
}

function changesOf(row: ExpertRow | null, patch: ExpertPatch): ExpertUpdate {
    const { name, type, availability, headline, location, bio, budget, coverUrl, projects, skills, languages, links, videoUrl, useOrganizationLogo } = patch
    return {
        ...(name !== undefined && { name }),
        ...(type !== undefined && { type }),
        ...(availability !== undefined && { availability }),
        ...(headline !== undefined && { headline: nullIfEmpty(headline) }),
        ...(location !== undefined && { location: nullIfEmpty(location) }),
        ...(bio !== undefined && { bio: nullIfEmpty(bio) }),
        ...(budget !== undefined && { budget: nullIfEmpty(budget) }),
        ...(coverUrl !== undefined && { banner_url: coverUrl }),
        ...(projects !== undefined && { projects }),
        ...(skills !== undefined && { skills: knownValues(skills, SKILL_OPTIONS, row?.skills ?? null) }),
        ...(languages !== undefined && { languages: knownValues(languages, LANGUAGE_OPTIONS, row?.languages ?? null) }),
        ...(links !== undefined && linkColumns(links)),
        ...(videoUrl !== undefined && { video_url: videoColumn(videoUrl) }),
        ...(useOrganizationLogo && { avatar_url: null }),
    }
}

// Declined means the organization asked to be left out, through the link of its invitation: nothing here
// puts it back, even a save that crossed it.
async function updateExpert(ctx: OrganizationContext, row: ExpertRow, changes: ExpertUpdate): Promise<void> {
    const { data, error } = await ctx.supabase
        .from('experts')
        .update<ExpertUpdate>({ ...changes, updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .eq('organization_id', ctx.organization.id)
        .neq('status', 'declined')
        .select('id')
    if (error) throw new Error(`Could not save the expert profile of organization ${ctx.organization.id}: ${error.message}`)
    if (!data?.length) throw new AppError('expertProfileDeclined')
}

// Two windows saved at once open one profile: the second finds the row of the first and writes on it.
async function createExpert(ctx: OrganizationContext, changes: ExpertUpdate): Promise<void> {
    const { supabase, organization } = ctx
    const side = await readOrganizationSide(ctx)
    for (let attempt = 0; attempt < 3; attempt++) {
        const first = { ...firstProfile(ctx, side.org_kind), ...changes }
        const values: ExpertInsert = { ...first, slug: await freeExpertSlug(supabase, slugifyExpertName(first.name)), status: 'draft', organization_id: organization.id }
        const { error } = await supabase.from('experts').insert<ExpertInsert>(values)
        if (!error) return
        if (error.code !== UNIQUE_VIOLATION) throw new Error(`Could not open the expert profile of organization ${organization.id}: ${error.message}`)
        const row = await readExpertRow(ctx)
        if (row) return updateExpert(ctx, row, changes)
    }
    throw new Error(`Could not find a free address for the expert profile of organization ${organization.id}`)
}

const revalidateProfile = (slug: string) => revalidateLanding(['/community/experts', `/community/experts/${slug}`])

export async function saveOrganizationExpert(ctx: OrganizationContext, input: unknown): Promise<void> {
    const patch = patchSchema.parse(input)
    const row = await readExpertRow(ctx)
    if (row?.status === 'declined') throw new AppError('expertProfileDeclined')
    checkPictures(ctx, row, patch)
    const changes = changesOf(row, patch)
    if (!row) return createExpert(ctx, changes)
    await updateExpert(ctx, row, changes)
    if (row.status === 'published') await revalidateProfile(row.slug)
}

// Submitting is publishing: the profile shows as soon as the plan allows it, without a review.
export async function submitOrganizationExpert(ctx: OrganizationContext): Promise<void> {
    const row = await readExpertRow(ctx)
    if (!row) throw new AppError('expertProfileIncomplete')
    if (row.status === 'declined') throw new AppError('expertProfileDeclined')
    if (row.status === 'published') return
    if (missingExpertDetails(profileOf(row, ctx.organization.icon_url)).length > 0) throw new AppError('expertProfileIncomplete')
    await updateExpert(ctx, row, { status: 'published', submitted_at: new Date().toISOString() })
    await revalidateProfile(row.slug)
}

export async function takeOrganizationExpertOff(ctx: OrganizationContext): Promise<void> {
    const row = await readExpertRow(ctx)
    if (row?.status !== 'published') return
    await updateExpert(ctx, row, { status: 'draft' })
    await revalidateProfile(row.slug)
}

// Rerun's team lets the profile of an organization it bills by hand on the page, or takes it back.
export async function setManualExpertListing(ctx: OrganizationContext, listed: boolean): Promise<void> {
    const { error } = await ctx.supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>({ expert_listing_manual: listed }).eq('id', ctx.organization.id).eq('billing', 'manual')
    if (error) throw new Error(`Could not set the expert listing of organization ${ctx.organization.id}: ${error.message}`)
    const row = await readExpertRow(ctx)
    if (row?.status === 'published') await revalidateProfile(row.slug)
}
