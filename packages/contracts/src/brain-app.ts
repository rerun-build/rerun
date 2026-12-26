import { z } from 'zod'

import { brainFileMetaSchema, brainFolderAncestors, brainPageSummarySchema, brainPageTypeSchema, type BrainFileMeta, type BrainPageSummary } from './brain.js'
import { engineDbTableSchema } from './engine-data.js'
import { publishedLinkSchema } from './published.js'
import { brainSkillAudienceSchema, brainSkillSchema, skillSummarySchema } from './skill.js'

// The Brain as the app reads it, through the same calls the web's Brain makes.

// A Box the person can open. A Box nobody named is null, shown as "Untitled Box".
export const brainBoxSchema = z.object({ id: z.string(), name: z.string().nullable() })
export type BrainBox = z.infer<typeof brainBoxSchema>

export const brainCoworkerSchema = z.object({ id: z.string(), name: z.string(), handle: z.string().nullable(), spaceId: z.string() })
export type BrainCoworker = z.infer<typeof brainCoworkerSchema>

// The Box an item reads as filed under: one the person cannot open, or one deleted since, reads
// as filed for everyone.
export function boxOfItem(spaceId: string | null | undefined, boxes: readonly BrainBox[]): BrainBox | null {
    if (!spaceId) return null
    return boxes.find(box => box.id === spaceId) ?? null
}

export function pagesOfBox<P extends Pick<BrainPageSummary, 'spaceId'>>(boxId: string | null, pages: readonly P[], boxes: readonly BrainBox[]): P[] {
    return pages.filter(page => (boxOfItem(page.spaceId, boxes)?.id ?? null) === boxId)
}

// A folder filed under a Box stands for what it holds: the files inside it filed the same way are
// not listed again under the Box.
export function filesOfBox<F extends Pick<BrainFileMeta, 'path' | 'spaceId'>>(boxId: string, files: readonly F[]): F[] {
    const filed = files.filter(file => file.spaceId === boxId)
    const paths = new Set(filed.map(file => file.path))
    return filed.filter(file => !brainFolderAncestors(file.path).some(ancestor => paths.has(ancestor)))
}

// A workspace gets its machine with its first coworker, and an engine from before the Brain has none:
// both read as a Brain that is not there yet rather than an error.
export const brainOverviewSchema = z.discriminatedUnion('available', [
    z.object({
        available: z.literal(true),
        pages: z.array(brainPageSummarySchema),
        openProposals: z.number().int().nonnegative(),
        boxes: z.array(brainBoxSchema),
        coworkers: z.array(brainCoworkerSchema),
        files: z.array(brainFileMetaSchema),
        skills: z.array(brainSkillSchema),
        skillsAvailable: z.boolean(),
        audienceAvailable: z.boolean(),
        editorsAvailable: z.boolean(),
        // The engine keeps the versions of the skills and their join lock.
        historyAvailable: z.boolean().default(false),
        // The engine keeps who reads each page (brain-access.ts).
        pageAccessAvailable: z.boolean().default(false),
    }),
    z.object({ available: z.literal(false), reason: z.enum(['no_machine', 'outdated']) }),
])
export type BrainOverview = z.infer<typeof brainOverviewSchema>

// Without a website, the one given at onboarding is read again.
export const brainSeedRequestSchema = z.object({ website: z.string().max(500).optional() })

// The longest title a page takes, which the app's field stops at.
export const BRAIN_PAGE_TITLE_MAX = 120

// `spaceId` files a new page under that Box once written.
export const brainPageSaveSchema = z.object({
    title: z.string().min(1).max(BRAIN_PAGE_TITLE_MAX),
    type: brainPageTypeSchema,
    content: z.string().max(60_000),
    sources: z.array(z.string().max(500)).max(50).default([]),
    baseHash: z.string().nullable(),
    spaceId: z.string().min(1).max(64).optional(),
})
export type BrainPageSave = z.input<typeof brainPageSaveSchema>

// Accepting may carry what the person retouched first; dismissing carries nothing more.
export const brainProposalDecisionSchema = z.object({
    decision: z.enum(['accept', 'dismiss']),
    title: z.string().min(1).max(BRAIN_PAGE_TITLE_MAX).optional(),
    type: brainPageTypeSchema.optional(),
    content: z.string().min(1).max(60_000).optional(),
})
export type BrainProposalDecision = z.infer<typeof brainProposalDecisionSchema>

export const brainPublishedListSchema = z.object({ links: z.array(publishedLinkSchema) })

export const brainSkillsViewSchema = z.object({
    available: z.boolean(),
    audienceAvailable: z.boolean(),
    historyAvailable: z.boolean().default(false),
    skills: z.array(brainSkillSchema),
    boxes: z.array(brainBoxSchema),
    coworkers: z.array(brainCoworkerSchema),
})
export type BrainSkillsView = z.infer<typeof brainSkillsViewSchema>

export const brainSkillViewSchema = z.object({ skill: brainSkillSchema })

export const brainSkillWriteSchema = z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(1000).default(''), body: z.string().trim().min(1) })

export const brainSkillAudienceRequestSchema = z.object({ audience: brainSkillAudienceSchema })

const coworkerShareableSkillsSchema = z.object({ coworker: brainCoworkerSchema, canShare: z.boolean(), skills: z.array(skillSummarySchema) })
export type ShareableSkills = z.infer<typeof coworkerShareableSkillsSchema>
export const shareableSkillsSchema = z.array(coworkerShareableSkillsSchema)

export const brainSkillShareRequestSchema = z.object({ agentId: z.string().min(1), slug: z.string().min(1), audience: brainSkillAudienceSchema.optional() })

// A folder of the shared folder, relative to its root ('' is the root).
export const sharedFilesQuerySchema = z.object({ path: z.string().max(1024).default('') })
export const sharedFileEntrySchema = z.object({ name: z.string(), type: z.enum(['file', 'dir', 'symlink']), size: z.number() })
export type SharedFileEntry = z.infer<typeof sharedFileEntrySchema>
export const sharedFilesSchema = z.object({ path: z.string(), entries: z.array(sharedFileEntrySchema) })

export const sharedTablesSchema = z.object({ tables: z.array(engineDbTableSchema) })

export const SHARED_TABLE_PAGE = 50
export const sharedTableQuerySchema = z.object({ offset: z.coerce.number().int().nonnegative().default(0), limit: z.coerce.number().int().min(1).max(200).default(SHARED_TABLE_PAGE) })
