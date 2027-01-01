import { z } from 'zod'

import { BUDGET_OPTIONS, EXPERT_AVAILABILITIES, EXPERT_STATUSES, EXPERT_TYPES, LANGUAGE_OPTIONS, SKILL_OPTIONS } from '@rerun/ui/experts/options'
import { EXPERT_PROFILE_LIMITS, expertLinkOf, expertVideoUrl } from '@rerun/ui/experts/profile'

import { isValidTimeZone } from './schedule/window'

const budgetValues: readonly string[] = BUDGET_OPTIONS
const skillValues: readonly string[] = SKILL_OPTIONS
const languageValues: readonly string[] = LANGUAGE_OPTIONS

const adminProjectSchema = z.object({
    id: z.string(),
    imageUrl: z.url({ protocol: /^https?$/ }),
    title: z.string().trim().min(1, 'A project needs a name').max(EXPERT_PROFILE_LIMITS.projectTitle),
    line: z.string().trim().max(EXPERT_PROFILE_LIMITS.projectLine),
})

export const adminExpertSchema = z.object({
    name: z.string().trim().min(1, 'Name is required'),
    slug: z
        .string()
        .trim()
        .min(1, 'Slug is required')
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug can only contain lowercase letters, numbers and dashes'),
    type: z.enum(EXPERT_TYPES),
    status: z.enum(EXPERT_STATUSES),
    organization_id: z.union([z.guid(), z.literal('')]),
    featured: z.boolean(),
    seo_indexed: z.boolean(),
    availability: z.enum(EXPERT_AVAILABILITIES),
    email: z.string().trim().refine(value => value === '' || z.string().email().safeParse(value).success, 'Invalid email'),
    location: z.string().trim(),
    timezone: z.string().trim().refine(value => value === '' || isValidTimeZone(value), 'Unknown timezone'),
    headline: z.string().trim().max(EXPERT_PROFILE_LIMITS.headline, 'Headline is too long'),
    bio: z.string().trim().max(EXPERT_PROFILE_LIMITS.bio, 'Bio is too long'),
    video_url: z.string().trim().refine(value => value === '' || expertVideoUrl(value) !== null, 'Not a YouTube video link'),
    projects: z.array(adminProjectSchema).max(EXPERT_PROFILE_LIMITS.projects),
    budget: z.string().trim().refine(value => value === '' || budgetValues.includes(value), 'Invalid budget'),
    avatar_url: z.string().trim(),
    banner_url: z.string().trim(),
    skills: z.array(z.string()).refine(values => values.every(value => skillValues.includes(value)), 'Invalid skill'),
    languages: z.array(z.string()).refine(values => values.every(value => languageValues.includes(value)), 'Invalid language'),
    // Blank lines are what a person leaves between two links.
    links: z
        .array(z.string().trim())
        .refine(values => values.every(value => value === '' || expertLinkOf(value) !== null), 'One of these is not a web address')
        .refine(values => values.filter(Boolean).length <= EXPERT_PROFILE_LIMITS.links, `Up to ${EXPERT_PROFILE_LIMITS.links} links`),
})

export type AdminExpertValues = z.infer<typeof adminExpertSchema>
