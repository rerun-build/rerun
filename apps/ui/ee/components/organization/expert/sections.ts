import type { ExpertDetail } from '@/ee/lib/organizations/expert-profile'

// The windows of the page: each sets one section of the profile.
export type ExpertSection = 'intro' | 'cover' | 'video' | 'about' | 'project' | 'skills' | 'links' | 'terms'

export const SECTION_OF_DETAIL: Record<ExpertDetail, ExpertSection> = { logo: 'intro', cover: 'cover', headline: 'intro', bio: 'about', work: 'project', skills: 'skills', languages: 'skills' }
