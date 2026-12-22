import { z } from 'zod'

import type { BrandTheme } from './theme-variables.js'
import type { WorkspaceFeatures } from './workspace-features.js'

// What the product calls itself in front of a reader: Rerun, or the organization that resells it.
// `organizationId` is what tells them apart: null is Rerun's own brand, with its own pages and offers.
export type Brand = {
    organizationId: string | null
    name: string
    // A square image with its own background. Null draws Rerun's mark.
    iconUrl: string | null
    // Its full logo, the lettering, worn instead of the icon and the name wherever a line has room.
    wordmark: BrandWordmark
    // What fills the half of the sign-in page beside the form.
    signInPanel: SignInPanel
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

// One of the two may be missing: the other is then worn in both themes.
export const brandWordmarkSchema = z.object({ light: z.string().nullable(), dark: z.string().nullable() })
export type BrandWordmark = z.infer<typeof brandWordmarkSchema>

export const SIGN_IN_PANEL_KINDS = ['none', 'colors', 'image'] as const

// `image` holds no address until its picture is given: the form then stays alone.
export const signInPanelSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('none') }), z.object({ kind: z.literal('colors') }), z.object({ kind: z.literal('image'), url: z.string().nullable() })])
export type SignInPanel = z.infer<typeof signInPanelSchema>

export function hasWordmark(brand: Pick<Brand, 'wordmark'>): boolean {
    return brand.wordmark.light !== null || brand.wordmark.dark !== null
}

// The version of the full logo a page of that theme wears: its own, else the other one.
export function wordmarkFor(wordmark: BrandWordmark, scheme: 'light' | 'dark'): string | null {
    return scheme === 'dark' ? (wordmark.dark ?? wordmark.light) : (wordmark.light ?? wordmark.dark)
}

export const RERUN_BRAND: Brand = {
    organizationId: null,
    name: 'Rerun',
    iconUrl: null,
    wordmark: { light: null, dark: null },
    signInPanel: { kind: 'none' },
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
