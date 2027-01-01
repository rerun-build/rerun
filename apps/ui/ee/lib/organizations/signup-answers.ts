// What the sign-up asks before it opens an organization. The checks of `organizations.org_kind` and
// `org_source` hold the same values.
export const ORGANIZATION_KINDS = ['agency', 'freelancer', 'consultant', 'other'] as const
export type OrganizationKind = (typeof ORGANIZATION_KINDS)[number]

// Written in place of an answer for an account that was already on Rerun: it is not asked.
export const EXISTING_ACCOUNT = 'existing_account'

export const ORGANIZATION_SOURCES = ['reddit', 'youtube', 'x', 'linkedin', 'tiktok', 'meta', 'ai', 'appsumo', 'referral', 'other'] as const
export type OrganizationSource = (typeof ORGANIZATION_SOURCES)[number]

export const SOURCE_DETAIL_MAX = 200
