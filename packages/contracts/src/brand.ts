import type { BrandTheme } from './theme-variables.js'
import type { WorkspaceFeatures } from './workspace-features.js'

// What the product calls itself in front of a reader: Rerun, or the organization that resells it.
// `organizationId` is what tells them apart: null is Rerun's own brand, with its own pages and offers.
export type Brand = {
    organizationId: string | null
    name: string
    // A square image with its own background. Null draws Rerun's mark.
    iconUrl: string | null
    // Null is the neutral palette for an organization, Rerun's indigo for Rerun.
    color: string | null
    // The picture of its Chief of Staff in place of the orb. Null shows its initials, and Rerun keeps its orb.
    chiefOfStaffImageUrl: string | null
    supportEmail: string | null
    // The domain of its own its emails leave from, once Resend verified it.
    emailDomain: string | null
    // The domain of its own its coworkers have their addresses on, once Resend verified it.
    coworkerEmailDomain: string | null
    // Where its people open the app, without a trailing slash. Null is Rerun's own address.
    appUrl: string | null
    // `billing` is where its clients pay it: served with the brand to anyone, shown to the admins of a workspace it runs.
    links: { docs: string | null; terms: string | null; privacy: string | null; billing: string | null }
    // The organization's full theme, when it set one: served as a stylesheet of its own.
    theme: BrandTheme | null
    // The store listings of its own phone apps, once published (RER-1254). Rerun's are MOBILE_STORE_URLS.
    stores: { ios: string | null; android: string | null }
}

export const RERUN_BRAND: Brand = {
    organizationId: null,
    name: 'Rerun',
    iconUrl: null,
    color: null,
    chiefOfStaffImageUrl: null,
    supportEmail: null,
    emailDomain: null,
    coworkerEmailDomain: null,
    appUrl: null,
    links: { docs: null, terms: null, privacy: null, billing: null },
    theme: null,
    stores: { ios: null, android: null },
}

// Rerun's own pages, community, offers and programs show on Rerun's brand only.
export function isWhiteLabel(brand: Brand): boolean {
    return brand.organizationId !== null
}

// Every workspace of Rerun has its Chief of Staff; one an organization runs has it once the
// organization gave it (its `chiefOfStaff` access).
export function hasChiefOfStaff(brand: Brand, features: Pick<WorkspaceFeatures, 'chiefOfStaff'>): boolean {
    return !isWhiteLabel(brand) || features.chiefOfStaff
}

// The domain of the example addresses shown in an empty email field.
export function exampleEmailDomain(brand: Brand): string {
    return isWhiteLabel(brand) ? 'company.com' : 'rerun.build'
}
