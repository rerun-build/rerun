import { foldText } from './slug.js'
import type { TemplateCategory } from './template-display.js'

// The lines of work the sign-up offers (the web's and the phone's), wider than the template categories so that more people find
// themselves in one: each still lands on the closest category, whose starter pack it gets. `about` is
// what the models read. The labels and the words people search by are in the language packs
// (`onboarding.sectors`).
export const SECTORS = [
    { id: 'freelance', category: 'productivity', about: 'Freelance, works alone for a few clients' },
    { id: 'agency', category: 'agencies', about: 'Agency' },
    { id: 'consulting', category: 'agencies', about: 'Consulting and coaching' },
    { id: 'creators', category: 'creators', about: 'Creator and media' },
    { id: 'ecommerce', category: 'ecommerce', about: 'Online shop' },
    { id: 'saas', category: 'saas', about: 'Software and tech' },
    { id: 'sales', category: 'sales', about: 'Sales and B2B' },
    { id: 'real-estate', category: 'real-estate', about: 'Real estate' },
    { id: 'legal', category: 'legal', about: 'Legal and compliance' },
    { id: 'finance', category: 'productivity', about: 'Accounting and finance' },
    { id: 'recruiting', category: 'recruiting', about: 'Recruiting and HR' },
    { id: 'health', category: 'other', about: 'Health and wellness' },
    { id: 'education', category: 'other', about: 'Education and training' },
    { id: 'hospitality', category: 'other', about: 'Restaurant and hospitality' },
    { id: 'trades', category: 'other', about: 'Trades and home services' },
    { id: 'nonprofit', category: 'other', about: 'Nonprofit' },
    { id: 'personal', category: 'productivity', about: 'Personal use, no company' },
    { id: 'student', category: 'productivity', about: 'Student, no company' },
] as const satisfies readonly { id: string; category: TemplateCategory; about: string }[]

export type Sector = (typeof SECTORS)[number]
export const SECTOR_IDS = SECTORS.map(sector => sector.id) as [Sector['id'], ...Sector['id'][]]
export type SectorId = Sector['id']

// What shows before anyone searches or asks for more: the answers most people give.
export const FIRST_SECTORS: readonly SectorId[] = ['freelance', 'agency', 'ecommerce', 'saas', 'personal', 'student']

export function sectorById(id: string | null | undefined): Sector | null {
    return SECTORS.find(sector => sector.id === id) ?? null
}

// The lines of work that may build for clients: the white label is for those who do.
const AGENCY_SECTORS: ReadonlySet<string> = new Set<SectorId>(['agency', 'freelance', 'consulting', 'saas'])

export function isAgencySector(id: string | null | undefined): boolean {
    return !!id && AGENCY_SECTORS.has(id)
}

/** Someone here for themselves, with no company behind them. */
export function isOwnUse(id: string | null | undefined): boolean {
    return id === 'personal' || id === 'student'
}

/** The sectors whose words hold what was typed, accents and case aside. */
export function searchSectors(query: string, wordsOf: (id: SectorId) => string): Sector[] {
    const needle = foldText(query.trim())
    if (!needle) return []
    return SECTORS.filter(sector => foldText(wordsOf(sector.id)).includes(needle))
}

// The apps the phone's last question offers first, by the industry a line of work files into: slugs of
// the services catalog, the ones people of that trade connect most.
export const ONBOARDING_APPS: Record<TemplateCategory, readonly string[]> = {
    ecommerce: ['shopify', 'stripe', 'gmail', 'instagram', 'meta-ads', 'notion', 'google-analytics', 'mailchimp', 'slack'],
    saas: ['github', 'linear', 'stripe', 'slack', 'notion', 'gmail', 'posthog', 'hubspot', 'vercel'],
    agencies: ['gmail', 'google-calendar', 'notion', 'slack', 'hubspot', 'google-drive', 'linkedin', 'meta-ads', 'calendly'],
    sales: ['hubspot', 'gmail', 'linkedin', 'google-calendar', 'pipedrive', 'calendly', 'slack', 'notion', 'attio'],
    recruiting: ['gmail', 'linkedin', 'google-calendar', 'notion', 'calendly', 'google-sheets', 'slack', 'airtable', 'google-drive'],
    'real-estate': ['gmail', 'google-calendar', 'google-sheets', 'hubspot', 'calendly', 'instagram', 'notion', 'google-drive', 'meta-ads'],
    legal: ['gmail', 'outlook', 'google-drive', 'google-calendar', 'notion', 'calendly', 'google-docs', 'xero', 'slack'],
    creators: ['instagram', 'x', 'linkedin', 'gmail', 'notion', 'stripe', 'google-drive', 'mailchimp', 'calendly'],
    productivity: ['gmail', 'google-calendar', 'notion', 'google-drive', 'slack', 'stripe', 'xero', 'google-sheets', 'calendly'],
    other: ['gmail', 'google-calendar', 'notion', 'google-drive', 'slack', 'stripe', 'google-sheets', 'instagram', 'calendly'],
}

export function onboardingAppsFor(sector: string | null | undefined): readonly string[] {
    return ONBOARDING_APPS[sectorById(sector)?.category ?? 'other']
}
