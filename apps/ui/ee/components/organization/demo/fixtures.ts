import { DAY_MS, DEFAULT_WORKSPACE_SETTINGS, MICROS_PER_CREDIT, PERMISSION_GROUPS, RERUN_BRAND, RERUN_CATALOG_ENTRIES, whiteLabelMonthlyCents, whiteLabelStripeTiers, whiteLabelWorkspaceCents, type Brand, type CoworkerLook, type OrganizationModels, type OrganizationRoleTemplate, type PermissionKey, type WorkspaceSettings } from '@rerun/contracts'
import type { WorkspaceRegion } from '@rerun/cloud/engines'

import type { Role } from '@/components/settings/roles/permission-catalog'
import type { AppsState } from '@/ee/components/organization/apps/types'
import type { BrandFields, ConsoleMachine, ConsolePerson, ConsoleTemplate, ConsoleWorkspace, CreditMovement, OrganizationIdentity, OrganizationRole } from '@/ee/components/organization/types'
import type { CreditBalance, CreditUsage } from '@/ee/lib/billing/credit-usage'
import type { PreviewSurface, PreviewTheme } from '@/ee/lib/organizations/console-routes'
import type { OrganizationApiKeyEntry } from '@/ee/services/organization-api-keys.service'
import type { OrganizationBilling } from '@/ee/services/organization-billing.service'
import type { BrandPictures } from '@/ee/services/organization-settings.service'
import { DEMO_ROOT } from '@/lib/demo/paths'

// The make-believe agency of the public demo of the console (rerun.build's white label page frames it):
// « Your brand » and five client workspaces. Nobody real: the repository is public.

// Every date is counted from the start of today, so the console never reads as months old, and the
// server and the browser draw the same day.
const TODAY = Date.parse(new Date().toISOString().slice(0, 10))
const daysAgo = (days: number, hour = 9) => new Date(TODAY - days * DAY_MS + hour * 3_600_000).toISOString()

const STAR = 'M256 92C270 198 314 242 420 256C314 270 270 314 256 420C242 314 198 270 92 256C198 242 242 198 256 92Z'
const ICON = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14b8a6"/><stop offset="1" stop-color="#0f4c81"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/><path fill="#fff" d="${STAR}"/></svg>`)}`

export const ORGANIZATION: OrganizationIdentity = { name: 'Your brand', iconUrl: ICON }
export const APP_URL = 'https://app.yourbrand.com'
export const BRAND: Brand = { ...RERUN_BRAND, organizationId: 'demo-console', name: 'Your brand', iconUrl: ICON, color: '#0d9488', appUrl: APP_URL }
export const SERVER_NAME = 'your-brand'

export const MAX_WORKSPACES = 10
export const RESERVE_MICROS = 4_800 * MICROS_PER_CREDIT
export const VIEWER = { name: 'Sam Carter', email: 'sam@yourbrand.com', photo: null }

const credits = (count: number) => count * MICROS_PER_CREDIT
const look = (color: string, eyes: CoworkerLook['eyes'], mouth: CoworkerLook['mouth'] = 'smile'): CoworkerLook => ({ color, eyes, mouth, material: 'fluffy' })

type Coworker = ConsoleWorkspace['coworkers'][number]
const coworker = (id: string, name: string, coworkerLook: CoworkerLook, status: Coworker['status'] = 'idle'): Coworker => ({ id, name, look: coworkerLook, status })

const workspace = (fields: Pick<ConsoleWorkspace, 'id' | 'name' | 'coworkers'> & Partial<ConsoleWorkspace>): ConsoleWorkspace => ({
    iconUrl: null,
    status: 'active',
    memberCount: 3,
    coworkerCount: fields.coworkers.length,
    pendingAdmin: null,
    creditMicros: credits(1_000),
    creditGiven: true,
    spentPerDayMicros: credits(25),
    machine: 'running',
    diskPercent: 38,
    lastActivityAt: daysAgo(0, 9),
    ...fields,
})

export const WORKSPACES: ConsoleWorkspace[] = [
    workspace({
        id: 1,
        name: 'Dental clinic',
        status: 'outOfCredit',
        creditMicros: 0,
        spentPerDayMicros: credits(40),
        memberCount: 4,
        coworkers: [coworker('dental-front', 'Front desk', look('#2b9bf4', 'happy'), 'offline'), coworker('dental-recall', 'Recall', look('#e935c1', 'round'), 'offline'), coworker('dental-reviews', 'Reviews', look('#00b862', 'wink'), 'offline')],
    }),
    workspace({
        id: 2,
        name: 'Yoga studio',
        creditMicros: credits(860),
        spentPerDayMicros: credits(21),
        diskPercent: 94,
        coworkers: [coworker('yoga-classes', 'Classes', look('#7a2cf5', 'sleepy', 'flat'), 'working'), coworker('yoga-social', 'Social', look('#ff6a13', 'star'))],
    }),
    workspace({
        id: 3,
        name: 'Real estate agency',
        creditMicros: credits(1_500),
        spentPerDayMicros: credits(30),
        memberCount: 2,
        pendingAdmin: { invitationId: 'invite-lea', email: 'lea@yourclient.com', expired: false },
        coworkers: [coworker('estate-leads', 'Leads', look('#0f52ff', 'glasses'), 'working'), coworker('estate-visits', 'Visits', look('#e935c1', 'heart')), coworker('estate-listings', 'Listings', look('#00b862', 'pill'))],
    }),
    workspace({
        id: 4,
        name: 'Fitness studio',
        creditMicros: credits(1_250),
        spentPerDayMicros: credits(30),
        coworkers: [coworker('fitness-members', 'Members', look('#ff6a13', 'round'), 'working'), coworker('fitness-coach', 'Coach', look('#2b9bf4', 'visor'))],
    }),
    workspace({
        id: 5,
        name: 'Law firm',
        creditMicros: credits(2_140),
        spentPerDayMicros: credits(56),
        coworkers: [coworker('law-intake', 'Intake', look('#5d6778', 'brows', 'flat')), coworker('law-docs', 'Documents', look('#7a2cf5', 'dot'), 'working')],
    }),
]

// The client's own people: the agency's team opens the workspace without being one of them.
export const MEMBERS: ConsolePerson<string>[] = [
    { userId: 'lea', name: 'Lea Martin', email: 'lea@yourclient.com', photo: null, role: 'admin', isSelf: false },
    { userId: 'marc', name: 'Marc Duval', email: 'marc@yourclient.com', photo: null, role: 'member', isSelf: false },
    { userId: 'sofia', name: 'Sofia Reyes', email: 'sofia@yourclient.com', photo: null, role: 'member', isSelf: false },
]

export const CLIENT_ROLES: Role[] = [
    { id: 'member', kind: 'default', defaultKey: 'member', permissions: [] },
    { id: 'admin', kind: 'admin', permissions: [] },
]

export const machineOf = (client: ConsoleWorkspace): ConsoleMachine => ({ state: 'running', disk: client.diskPercent === null ? null : { usedMb: client.diskPercent * 400, totalMb: 40_000 } })

// A month of spend, a little uneven, for the Usage chart of a client's page.
export function usageOf(client: ConsoleWorkspace): { balance: CreditBalance; usage: CreditUsage } {
    const days = Array.from({ length: 30 }, (_, index) => {
        const day = daysAgo(30 - index).slice(0, 10)
        const swing = 0.8 + 0.25 * Math.sin(index / 2.5) + ((index * 7) % 5) / 25
        return { day, aiMicros: Math.round(client.spentPerDayMicros * swing * 0.85), dataMicros: Math.round(client.spentPerDayMicros * swing * 0.15) }
    })
    const used = days.reduce((sum, day) => sum + day.aiMicros + day.dataMicros, 0)
    const ai = days.reduce((sum, day) => sum + day.aiMicros, 0)
    return {
        balance: { usedAiMicros: ai, usedDataMicros: used - ai, monthLeftMicros: client.creditMicros, topupLeftMicros: 0, leftMicros: client.creditMicros, wholeMicros: client.creditMicros + used },
        usage: { period: { start: days[0].day, end: days[days.length - 1].day }, days, bySource: [{ source: { kind: 'ai', tier: 'balanced' }, micros: ai, calls: 1_840 }], byCoworker: [], latest: [] },
    }
}

// The roles the agency writes once: each permission of a group up to the level the role holds there.
const upTo = (levels: Partial<Record<(typeof PERMISSION_GROUPS)[number]['id'], number>>): PermissionKey[] => PERMISSION_GROUPS.flatMap(group => group.permissions.filter(permission => permission.tier <= (levels[group.id] ?? 0)).map(permission => permission.key))

export const ROLES: OrganizationRoleTemplate[] = [
    { id: 'front-desk', name: 'Front desk', permissions: upTo({ coworkers: 2, conversations: 2, brain: 1, boxes: 1 }), reach: { kind: 'all' }, memberCount: 9, createdAt: daysAgo(52, 10) },
    { id: 'account-manager', name: 'Account manager', permissions: upTo({ coworkers: 3, conversations: 3, chiefOfStaff: 2, boxes: 2, brain: 3, apps: 2, publishing: 2, members: 1 }), reach: { kind: 'all' }, memberCount: 4, createdAt: daysAgo(52, 11) },
    { id: 'reviewer', name: 'Reviewer', permissions: upTo({ coworkers: 1, conversations: 1, brain: 1 }), reach: { kind: 'all' }, memberCount: 6, createdAt: daysAgo(44, 14) },
]

export const API_KEYS: OrganizationApiKeyEntry[] = [
    { id: 'key-crm', name: 'CRM sync', prefix: 'rko_4f2a', access: 'write', createdBy: { userId: 'sam', email: 'sam@yourbrand.com' }, createdAt: daysAgo(36), expiresAt: null, lastUsedAt: daysAgo(0, 8) },
    { id: 'key-claude', name: 'Claude', prefix: 'rko_9c1e', access: 'read', createdBy: { userId: 'sam', email: 'sam@yourbrand.com' }, createdAt: daysAgo(20, 16), expiresAt: daysAgo(-70, 16), lastUsedAt: daysAgo(1, 17) },
]

// The agency's library: the teams it built once and hands to its clients, drawn awake (a template has no status).
const saved = (coworkers: Coworker[]): ConsoleTemplate['coworkers'] => coworkers.map(({ id, name, look }) => ({ id, name, look }))

export const TEMPLATES: ConsoleTemplate[] = [
    { id: 'front-desk', name: 'Front desk team', description: 'Answers calls and messages, books appointments and sends the reminders.', coworkers: saved(WORKSPACES[0].coworkers.slice(0, 2)), source: { id: 1, name: 'Dental clinic' }, reach: { kind: 'all' }, installCount: 4, capturedAt: daysAgo(50, 10), chiefOfStaffInstall: null },
    { id: 'reviews', name: 'Review booster', description: 'Asks happy customers for a review and answers every new one the same day.', coworkers: saved(WORKSPACES[0].coworkers.slice(2)), source: { id: 1, name: 'Dental clinic' }, reach: { kind: 'chosen', workspaceIds: [1, 2, 4] }, installCount: 3, capturedAt: daysAgo(42, 15), chiefOfStaffInstall: null },
    { id: 'leads', name: 'Lead follow-up', description: 'Replies to every new lead within minutes and books the first visit.', coworkers: saved(WORKSPACES[2].coworkers.slice(0, 2)), source: { id: 3, name: 'Real estate agency' }, reach: { kind: 'all' }, installCount: 2, capturedAt: daysAgo(23), chiefOfStaffInstall: null },
    { id: 'intake', name: 'Client intake', description: 'Collects the documents a new file needs and keeps them in order.', coworkers: saved(WORKSPACES[4].coworkers), source: { id: 5, name: 'Law firm' }, reach: { kind: 'internal' }, installCount: 0, capturedAt: daysAgo(9, 11), chiefOfStaffInstall: null },
]

export const ACCESS: WorkspaceSettings = DEFAULT_WORKSPACE_SETTINGS

export const MODELS: OrganizationModels = { source: 'rerun_credit', keyHint: null, keyError: null, tiers: {}, catalog: RERUN_CATALOG_ENTRIES, monthlyCapUsd: null }

export const MOVEMENTS: CreditMovement[] = [
    { id: 'm-4', kind: 'allocation', workspaceName: 'Law firm', actorName: 'Sam Carter', note: null, micros: -credits(1_000), reversed: false, reversalOf: null, createdAt: daysAgo(3, 10) },
    { id: 'm-3', kind: 'allocation', workspaceName: 'Fitness studio', actorName: 'Sam Carter', note: null, micros: -credits(800), reversed: false, reversalOf: null, createdAt: daysAgo(6, 16) },
    { id: 'm-2', kind: 'allocation', workspaceName: 'Real estate agency', actorName: 'Nina Park', note: 'Launch month', micros: -credits(1_500), reversed: false, reversalOf: null, createdAt: daysAgo(15) },
    { id: 'm-1', kind: 'purchase', workspaceName: null, actorName: 'Sam Carter', note: null, micros: credits(10_000), reversed: false, reversalOf: null, createdAt: daysAgo(22, 8) },
]

export const BRAND_FIELDS: BrandFields = { name: BRAND.name, color: '#0d9488', supportEmail: 'help@yourbrand.com', docsUrl: 'https://yourbrand.com/help', termsUrl: 'https://yourbrand.com/terms', privacyUrl: 'https://yourbrand.com/privacy', billingUrl: '' }
export const BRAND_PICTURES: BrandPictures = { wordmarkLight: null, wordmarkDark: null, signInPanel: 'none', signInImageUrl: null }

export const APPS: AppsState = { kind: 'offer', manual: false }

// The agency's own team: they open every client's workspace and never show among its members.
export const TEAM: ConsolePerson<OrganizationRole>[] = [
    { userId: 'sam', name: 'Sam Carter', email: 'sam@yourbrand.com', photo: null, role: 'owner', isSelf: true },
    { userId: 'nina', name: 'Nina Park', email: 'nina@yourbrand.com', photo: null, role: 'admin', isSelf: false },
    { userId: 'omar', name: 'Omar Haddad', email: 'omar@yourbrand.com', photo: null, role: 'admin', isSelf: false },
]

export const BILLING_SEATS = MAX_WORKSPACES
// The month paid for ends in ten days, whatever the day.
export const DEMO_PERIOD_END = daysAgo(-10, 0)

export const BILLING: OrganizationBilling = {
    mode: 'stripe',
    status: 'active',
    currency: 'usd',
    pendingCurrency: null,
    currencyLock: null,
    seats: MAX_WORKSPACES,
    activeWorkspaces: WORKSPACES.length,
    workspaceCents: whiteLabelWorkspaceCents(MAX_WORKSPACES),
    priceTiers: whiteLabelStripeTiers(),
    proAppsCents: 0,
    machinesCents: 0,
    monthlyCents: whiteLabelMonthlyCents(MAX_WORKSPACES),
    periodEnd: DEMO_PERIOD_END,
    trialEndsAt: null,
    cancelAt: null,
    endedAt: null,
    deletionAt: null,
    scheduledSeats: null,
    autoTopUp: { enabled: true, pausedAt: null, threshold: 2, batch: 5, max: 40 },
    card: { brand: 'visa', last4: '4242', expMonth: 8, expYear: 2028 },
}

// Rerun Cloud's regions as the console lists them (`listWorkspaceRegions` reads them off its pool).
export const REGIONS: WorkspaceRegion[] = [
    { id: 'de', country: 'DE', city: 'Falkenstein', timeZone: 'Europe/Berlin', continent: 'europe', available: true },
    { id: 'fi', country: 'FI', city: 'Helsinki', timeZone: 'Europe/Helsinki', continent: 'europe', available: true },
    { id: 'fr', country: 'FR', city: 'Roubaix', timeZone: 'Europe/Paris', continent: 'europe', available: true },
    { id: 'pl', country: 'PL', city: 'Warsaw', timeZone: 'Europe/Warsaw', continent: 'europe', available: true },
    { id: 'ca', country: 'CA', city: 'Montréal', timeZone: 'America/Toronto', continent: 'northAmerica', available: true },
    { id: 'us', country: 'US', city: 'Virginia', timeZone: 'America/New_York', continent: 'northAmerica', available: true },
]

const DEMO_CONSOLE_PATH = `${DEMO_ROOT}/console`
// The brand's previews, served by the demo itself: the console's own route reads an organization.
export const demoPreviewPath = (surface: PreviewSurface, theme: PreviewTheme) => `${DEMO_CONSOLE_PATH}/preview/${surface}?theme=${theme}`
