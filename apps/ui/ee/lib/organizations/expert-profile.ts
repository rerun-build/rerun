import type { ExpertAvailability, ExpertType } from '@rerun/ui/experts/options'
import type { ExpertProject } from '@rerun/ui/experts/profile'

import { organizationBillingStatus } from '@/ee/lib/billing/white-label'

// Whether the plan of an organization lets its profile show. `paid` is the condition of `listed_experts`,
// the view the site reads; the others say what is in the way. `onRequest`: billed by hand, and Rerun's
// team has not opened the page to it.
export type ExpertPlan = 'none' | 'trial' | 'paid' | 'late' | 'ended' | 'suspended' | 'onRequest'

type ExpertProfileStatus = 'draft' | 'published' | 'declined'

export type ExpertProfile = {
    // Null until something of it is saved: what shows is what the organization already says of itself.
    slug: string | null
    status: ExpertProfileStatus
    submittedAt: string | null
    plan: ExpertPlan
    planStartsAt: string | null
    name: string
    headline: string
    type: ExpertType
    location: string
    logoUrl: string | null
    // A picture of its own, set by Rerun's team, in place of the organization's logo.
    ownLogo: boolean
    coverUrl: string
    videoUrl: string | null
    bio: string
    projects: ExpertProject[]
    skills: string[]
    languages: string[]
    budget: string | null
    availability: ExpertAvailability
    links: string[]
}

export const EXPERT_DETAILS = ['logo', 'cover', 'headline', 'bio', 'work', 'skills', 'languages'] as const
export type ExpertDetail = (typeof EXPERT_DETAILS)[number]

type ExpertDetails = Pick<ExpertProfile, 'logoUrl' | 'coverUrl' | 'headline' | 'bio' | 'projects' | 'skills' | 'languages'>

const FILLED: Record<ExpertDetail, (profile: ExpertDetails) => boolean> = {
    logo: profile => !!profile.logoUrl,
    cover: profile => !!profile.coverUrl,
    headline: profile => profile.headline.trim() !== '',
    bio: profile => profile.bio.trim() !== '',
    work: profile => profile.projects.length > 0,
    skills: profile => profile.skills.length > 0,
    languages: profile => profile.languages.length > 0,
}

// What a profile still needs before it can be submitted.
export const missingExpertDetails = (profile: ExpertDetails): ExpertDetail[] => EXPERT_DETAILS.filter(detail => !FILLED[detail](profile))

type PlanRow = Parameters<typeof organizationBillingStatus>[0] & { billing: string; status: string }

export function expertPlanOf(organization: PlanRow, manualListing: boolean): ExpertPlan {
    const open = organization.status === 'active' && !organization.ended_at
    if (organization.billing === 'manual') {
        if (!open) return organization.ended_at ? 'ended' : 'suspended'
        return manualListing ? 'paid' : 'onRequest'
    }
    if (open && organization.subscription_status === 'active') return 'paid'
    const billing = organizationBillingStatus(organization)
    if (billing === 'ended') return 'ended'
    if (billing === 'past_due' || billing === 'paymentDue') return 'late'
    if (!open) return 'suspended'
    return billing === 'notStarted' ? 'none' : 'trial'
}

// Where a profile stands: what is left to fill in, waiting for its plan, on the page, or off it.
export type ExpertListing = 'incomplete' | 'ready' | 'off' | 'waitingPlan' | 'onRequest' | 'live' | 'late' | 'lapsed' | 'suspended' | 'declined'

const SUBMITTED_LISTING: Record<ExpertPlan, ExpertListing> = { none: 'waitingPlan', trial: 'waitingPlan', paid: 'live', late: 'late', ended: 'lapsed', suspended: 'suspended', onRequest: 'onRequest' }

// A profile on the page stays there when one of its details is emptied: it says what is missing, no more.
export function expertListingOf(profile: ExpertDetails & Pick<ExpertProfile, 'status' | 'submittedAt' | 'plan'>): ExpertListing {
    if (profile.status === 'declined') return 'declined'
    if (profile.status === 'published') return SUBMITTED_LISTING[profile.plan]
    if (missingExpertDetails(profile).length > 0) return 'incomplete'
    return profile.submittedAt ? 'off' : 'ready'
}
