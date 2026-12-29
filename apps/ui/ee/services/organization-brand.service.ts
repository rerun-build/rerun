// No 'server-only': the emails sent from a Trigger.dev task ask for the brand of their workspace.
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { brandThemeOf, isEmptyTheme, organizationThemeSchema, type Brand, type BrandTheme, type OrganizationTheme, type SignInPanel } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { keeper } from '@/ee/lib/organizations/keeper'
import { organizationDefaultOrigin, organizationOrigin } from '@/lib/brand/host'
import { organizationRootDomain } from '@/lib/brand/root-domain'
import { splitPagesHost } from '@/lib/published/host'
import { THEME_CSS_FORMAT } from '@/lib/brand/theme-css'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>

const BRAND_COLUMNS = ['id', 'name', 'slug', 'status', 'icon_url', 'wordmark_light_url', 'wordmark_dark_url', 'sign_in_panel', 'sign_in_image_url', 'color', 'chief_of_staff_image_url', 'support_email', 'docs_url', 'terms_url', 'privacy_url', 'billing_url', 'theme', 'apps_pack'] as const

type BrandRow = Pick<Database['public']['Tables']['organizations']['Row'], (typeof BRAND_COLUMNS)[number]>

// Their verified email domains: the one their emails leave from, the one their coworkers' addresses are on.
type EmailDomains = { sending: string | null; coworkers: string | null }
const NO_EMAIL_DOMAINS: EmailDomains = { sending: null, coworkers: null }

const NO_STORES: Brand['stores'] = { ios: null, android: null }

// `hostname` is the domain of theirs being served.
export function organizationBrand(row: Omit<BrandRow, 'status'>, hostname: string | null = null, emailDomains: EmailDomains = NO_EMAIL_DOMAINS, stores: Brand['stores'] = NO_STORES): Brand {
    return {
        organizationId: row.id,
        name: row.name,
        iconUrl: row.icon_url,
        wordmark: { light: row.wordmark_light_url, dark: row.wordmark_dark_url },
        signInPanel: signInPanelOf(row),
        color: row.color,
        chiefOfStaffImageUrl: row.chief_of_staff_image_url,
        supportEmail: row.support_email,
        emailDomain: emailDomains.sending,
        coworkerEmailDomain: emailDomains.coworkers,
        appUrl: organizationOrigin(row.slug, hostname),
        links: { docs: row.docs_url, terms: row.terms_url, privacy: row.privacy_url, billing: row.billing_url },
        theme: brandThemeOfRow(row.theme),
        stores,
    }
}

function signInPanelOf(row: Pick<BrandRow, 'sign_in_panel' | 'sign_in_image_url'>): SignInPanel {
    if (row.sign_in_panel === 'image') return { kind: 'image', url: row.sign_in_image_url }
    return row.sign_in_panel === 'colors' ? { kind: 'colors' } : { kind: 'none' }
}

// The theme as it was written, or null when there is none or it no longer reads: a theme the app
// cannot check is never served.
export function storedTheme(value: unknown): OrganizationTheme | null {
    if (!value) return null
    const parsed = organizationThemeSchema.safeParse(value)
    return parsed.success && !isEmptyTheme(parsed.data) ? parsed.data : null
}

export function themeVersion(theme: OrganizationTheme): string {
    return createHash('sha256').update(`${THEME_CSS_FORMAT}:${JSON.stringify(theme)}`).digest('hex').slice(0, 12)
}

function brandThemeOfRow(value: unknown): BrandTheme | null {
    const theme = storedTheme(value)
    return theme && brandThemeOf(theme, themeVersion(theme))
}

export async function brandOfOrganization(supabase: Client, row: Omit<BrandRow, 'status'>): Promise<Brand> {
    const [hostname, emailDomains, stores] = await Promise.all([organizationDefaultOrigin(row.slug) ? readServedHostname(supabase, row.id) : null, readEmailDomains(supabase, row.id), readStores(supabase, row)])
    return organizationBrand(row, hostname, emailDomains, stores)
}

// Its phone apps its clients are offered: those published, while it holds a pack with them.
async function readStores(supabase: Client, row: Pick<BrandRow, 'id' | 'apps_pack'>): Promise<Brand['stores']> {
    if (row.apps_pack !== 'mobile' && row.apps_pack !== 'pack') return NO_STORES
    const { data, error } = await selectMany(supabase, 'organization_apps', ['platform', 'url'] as const, { organization_id: row.id, status: 'live', platform: ['ios', 'android'] })
    if (error) throw new Error(`Could not read the apps of organization ${row.id}: ${error.message}`)
    const url = (platform: string) => data?.find(app => app.platform === platform)?.url ?? null
    return { ios: url('ios'), android: url('android') }
}

async function readEmailDomains(supabase: Client, organizationId: string): Promise<EmailDomains> {
    const { data, error } = await selectMany(supabase, 'organization_email_domains', ['domain', 'purpose'] as const, { organization_id: organizationId, status: 'verified' })
    if (error) throw new Error(`Could not read the email domains of organization ${organizationId}: ${error.message}`)
    const verified = (purpose: string) => data?.find(domain => domain.purpose === purpose)?.domain ?? null
    return { sending: verified('sending'), coworkers: verified('coworkers') }
}

// The first domain they had served keeps being the one they are reached at, while it points here: one
// that stopped is still answered for a day, and no link is written to it, a sign-in link least of all.
async function readServedHostname(supabase: Client, organizationId: string): Promise<string | null> {
    const { data, error } = await selectMany(supabase, 'organization_domains', ['hostname'] as const, { organization_id: organizationId, kind: 'app', status: 'active', failing_since: { isNull: true } }, { column: 'created_at', ascending: true }, 1)
    if (error) throw new Error(`Could not read the domain of organization ${organizationId}: ${error.message}`)
    return data?.[0]?.hostname ?? null
}

type Address = { kind: 'organization'; slug: string } | { kind: 'domain'; hostname: string }
// `defaultOrigin` is set on a domain of their own: the address Rerun itself answers for, whatever
// becomes of their DNS.
export type HostedOrganization = { brand: Brand; organizationId: string; suspended: boolean; defaultOrigin: string | null }

const brandsOfWorkspaces = keeper(readBrandOfWorkspace)
const organizationsOfHosts = keeper(readOrganizationOfHost)
const pagesHostsOfOrganizations = keeper(readPagesHost)
const organizationsOfPagesHosts = keeper(readOrganizationOfPagesHost)

// Its team just changed what it shows or where it is served. The other processes follow within the
// half minute.
export function forgetOrganizationBrands(): void {
    brandsOfWorkspaces.forget()
    organizationsOfHosts.forget()
    pagesHostsOfOrganizations.forget()
    organizationsOfPagesHosts.forget()
}

// Null for a workspace that answers to Rerun itself. A read that failed throws: taken for "no
// organization", it would send a client an email in Rerun's name.
export async function organizationBrandOfWorkspace(workspaceId: number): Promise<Brand | null> {
    return brandsOfWorkspaces.get(workspaceId)
}

async function readBrandOfWorkspace(workspaceId: number): Promise<Brand | null> {
    const supabase = createServiceRoleClient()
    const { data: workspace, error } = await selectMaybeSingle(supabase, 'workspaces', ['organization_id'] as const, { id: workspaceId })
    if (error) throw new Error(`Could not read the organization of workspace ${workspaceId}: ${error.message}`)
    return workspace?.organization_id ? readBrand(supabase, workspace.organization_id) : null
}

async function readBrand(supabase: Client, organizationId: string): Promise<Brand> {
    const { data: organization, error } = await selectMaybeSingle(supabase, 'organizations', BRAND_COLUMNS, { id: organizationId })
    if (error || !organization) throw new Error(`Could not read organization ${organizationId}: ${error?.message ?? 'no row'}`)
    return brandOfOrganization(supabase, organization)
}

// Null for an address no organization has: never claimed, or not proven to be theirs.
export async function organizationOfHost(address: Address): Promise<HostedOrganization | null> {
    return organizationsOfHosts.get(address.kind === 'organization' ? `slug:${address.slug}` : `domain:${address.hostname}`)
}

async function readOrganizationOfHost(key: string): Promise<HostedOrganization | null> {
    const supabase = createServiceRoleClient()
    const [kind, name] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    const filter = kind === 'slug' ? { slug: name } : await ownerOfDomain(supabase, name)
    if (!filter) return null
    const { data: organization, error } = await selectMaybeSingle(supabase, 'organizations', BRAND_COLUMNS, filter)
    if (error) throw new Error(`Could not read the organization of ${name}: ${error.message}`)
    return organization && { brand: await brandOfOrganization(supabase, organization), organizationId: organization.id, suspended: organization.status !== 'active', defaultOrigin: kind === 'slug' ? null : organizationDefaultOrigin(organization.slug) }
}

async function ownerOfDomain(supabase: Client, hostname: string): Promise<{ id: string } | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'organization_domains', ['organization_id'] as const, { hostname, kind: 'app', status: 'active' })
    if (error) throw new Error(`Could not read the owner of ${hostname}: ${error.message}`)
    return data && { id: data.organization_id }
}

// The domain the pages of an organization's workspaces are published under, once it is proven.
export async function pagesHostOfWorkspace(workspaceId: number): Promise<string | null> {
    const brand = await organizationBrandOfWorkspace(workspaceId)
    return brand?.organizationId ? pagesHostsOfOrganizations.get(brand.organizationId) : null
}

async function readPagesHost(organizationId: string): Promise<string | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'organization_domains', ['hostname'] as const, { organization_id: organizationId, kind: 'pages', status: 'active' })
    if (error) throw new Error(`Could not read the pages domain of organization ${organizationId}: ${error.message}`)
    return data?.hostname ?? null
}

// A page asked on an organization's pages domain: `<slug>.pages.agency.com`, `<slug>.agency-pages.com`.
// Only a name one label under a proven pages domain is one.
export async function organizationOfPagesHost(hostname: string): Promise<{ organizationId: string; slug: string } | null> {
    const page = splitPagesHost(hostname)
    const organizationId = page && (await organizationsOfPagesHosts.get(page.parent))
    return page && organizationId ? { organizationId, slug: page.slug } : null
}

async function readOrganizationOfPagesHost(hostname: string): Promise<string | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'organization_domains', ['organization_id'] as const, { hostname, kind: 'pages', status: 'active' })
    if (error) throw new Error(`Could not read the owner of ${hostname}: ${error.message}`)
    return data?.organization_id ?? null
}

// Where third parties call a workspace for years (a trigger's URL): the default address, which a
// domain that comes and goes never breaks.
export async function organizationDefaultUrlOfWorkspace(workspaceId: number): Promise<string | null> {
    if (!organizationRootDomain()) return null
    const brand = await organizationBrandOfWorkspace(workspaceId)
    return brand?.organizationId ? organizationDefaultUrl(brand.organizationId) : null
}

export async function organizationDefaultUrl(organizationId: string): Promise<string | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'organizations', ['slug'] as const, { id: organizationId })
    if (error) throw new Error(error.message)
    return data && organizationDefaultOrigin(data.slug)
}

// The organization an account deals with, when it deals with a single one and with Rerun nowhere: the
// workspaces it works in, else the invitations that wait for it. The team of an organization is not
// its client.
export async function organizationBrandOfAccount({ userId, email }: { userId: string | null; email: string }): Promise<Brand | null> {
    const supabase = createServiceRoleClient()
    const organizations = (userId && (await organizationsJoined(supabase, userId))) || (await organizationsInviting(supabase, email))
    const [only, ...others] = new Set(organizations)
    return only && others.length === 0 ? readBrand(supabase, only) : null
}

async function organizationsOf(supabase: Client, workspaceIds: number[]): Promise<(string | null)[]> {
    if (workspaceIds.length === 0) return []
    const { data, error } = await selectMany(supabase, 'workspaces', ['organization_id'] as const, { id: workspaceIds })
    if (error) throw new Error(error.message)
    return (data ?? []).map(workspace => workspace.organization_id)
}

async function organizationsJoined(supabase: Client, userId: string): Promise<(string | null)[] | null> {
    const { data, error } = await selectMany(supabase, 'workspace_members', ['workspace_id'] as const, { user_id: userId, organization_staff: false })
    if (error) throw new Error(error.message)
    return data?.length ? organizationsOf(supabase, data.map(row => row.workspace_id)) : null
}

async function organizationsInviting(supabase: Client, email: string): Promise<(string | null)[]> {
    const { data, error } = await selectMany(supabase, 'workspace_invitations', ['workspace_id'] as const, { email: email.toLowerCase(), status: 'pending', expires_at: { gt: new Date().toISOString() } })
    if (error) throw new Error(error.message)
    return organizationsOf(supabase, (data ?? []).map(row => row.workspace_id))
}
