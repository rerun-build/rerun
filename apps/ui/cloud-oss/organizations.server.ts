import type { User } from '@supabase/supabase-js'
import type { AccessProfile, AiDataSettings, AiProfile, BillingInterval, Brand, CatalogEntry, OpenRouterModel, OrganizationCoworkerImage, OrganizationApiAccess, OrganizationModelKey, OrganizationPaymentsPage, WhiteLabelStripeTier, WorkspaceFeatures, WorkspaceModels } from '@rerun/contracts'
import type { Locale } from '@rerun/i18n'

import type { OrganizationPassword, PasswordGrant, PasswordSave, PasswordSignIn, PasswordSignInAsk, PasswordWrite } from '@/lib/auth/organization-password'
import type { OrganizationAppSlug } from '@/lib/apps/types'
import type { ImageFile } from '@/lib/images/upload'

// No organization in this build: every workspace carries Rerun's own brand, every host is Rerun's, and
// nobody's account is tied to the team of one. No 'server-only', like its Rerun Cloud twin: the emails
// sent from a background task ask for a brand too.
export async function organizationBrandOfWorkspace(_workspaceId: number): Promise<Brand | null> {
    return null
}

export async function organizationDefaultUrlOfWorkspace(_workspaceId: number): Promise<string | null> {
    return null
}

export async function organizationBrandOfAccount(_account: { userId: string | null; email: string }): Promise<Brand | null> {
    return null
}

export type HostedOrganization = { brand: Brand; organizationId: string; suspended: boolean; defaultOrigin: string | null }

export async function organizationOfHost(_address: { kind: 'organization'; slug: string } | { kind: 'domain'; hostname: string }): Promise<HostedOrganization | null> {
    return null
}

// Nobody has a pages domain of their own: every page goes under the instance's publish host.
export async function pagesHostOfWorkspace(_workspaceId: number): Promise<string | null> {
    return null
}

export async function organizationOfPagesHost(_hostname: string): Promise<{ organizationId: string; slug: string } | null> {
    return null
}

// No organization has a domain of its own for its coworkers' addresses.
export async function organizationsOfCoworkerDomains(_domains: string[]): Promise<Map<string, string>> {
    return new Map()
}

// Whether the edge may get a certificate for a name.
export async function isServedHostname(_hostname: string): Promise<boolean> {
    return false
}

// The domains of the organizations the edge serves, besides their default addresses.
export async function servedDomainHostnames(): Promise<string[]> {
    return []
}

export type InvitedSignIn = { organizationId: string; brand: Brand; email: string; ip: string; locale: Locale }
export type InvitedSignInOutcome = 'asked' | 'too_many'

export async function askInvitedSignInCode(_ask: InvitedSignIn): Promise<InvitedSignInOutcome> {
    return 'too_many'
}

// No organization lets anyone sign in with a password here.
export async function passwordSignInAllowed(_organizationId: string): Promise<boolean> {
    return false
}

export async function passwordOfAccount(_user: User, _organizationId: string): Promise<OrganizationPassword | null> {
    return null
}

export async function setOrganizationPassword(_user: User, _organizationId: string, _password: string, _write: PasswordWrite): Promise<PasswordSave> {
    return 'unavailable'
}

export async function signInWithOrganizationPassword(_ask: PasswordSignInAsk, _grant: () => Promise<PasswordGrant>): Promise<PasswordSignIn> {
    return 'wrong'
}

export async function joinOrganization(_user: User, _organizationId: string, _options: { locale: Locale }): Promise<{ signedUp: boolean } | null> {
    return null
}

export async function isInOrganizationTeam(_organizationId: string, _userId: string): Promise<boolean> {
    return false
}

export async function leaveOrganizations(_userId: string): Promise<void> {}

export async function reachesBeyondOrganization(_userId: string, _organizationId: string): Promise<boolean> {
    return false
}

// The machine of an organization's workspace, as its console drives it.
export type OrganizationMachine = { managed: boolean; running: boolean | null; disk: { usedMb: number; totalMb: number } | null }

const NO_ORGANIZATIONS = 'Organizations are part of Rerun Cloud.'

export async function readOrganizationMachine(_workspaceId: number): Promise<OrganizationMachine | null> {
    return null
}

export async function readOrganizationMachines(_workspaceIds: number[]): Promise<Map<number, OrganizationMachine>> {
    return new Map()
}

export async function archiveOrganizationMachine(_workspaceId: number): Promise<void> {
    throw new Error(NO_ORGANIZATIONS)
}

export async function restoreOrganizationMachine(_workspaceId: number): Promise<void> {
    throw new Error(NO_ORGANIZATIONS)
}

export async function restartOrganizationMachine(_workspaceId: number): Promise<void> {
    throw new Error(NO_ORGANIZATIONS)
}

// `trial`: it opened on the free trial, nothing is paid before its end.
export type NewOrganization = { organizationId: string; name: string; slug: string; workspaces: number; email: string | null; ownerMissing: boolean; trial: boolean }

// No workspace answers to an organization here, so none has a library of coworker images.
export async function coworkerImagesOfWorkspace(_workspaceId: number): Promise<{ organizationId: string; images: OrganizationCoworkerImage[] } | null> {
    return null
}

export async function hostCoworkerImage(_organizationId: string, _folder: string, _file: ImageFile): Promise<string> {
    throw new Error(NO_ORGANIZATIONS)
}

// Nothing is sold to an organization here, so nothing was paid.
export async function readOrganizationPayments(_cursor: string | null): Promise<OrganizationPaymentsPage> {
    return { payments: [], next: null }
}

export type OrganizationApiKeyOrigin = 'console' | 'mcp' | 'agent_setup'
export type OrganizationApiKeyEntry = {
    id: string
    name: string
    prefix: string
    access: OrganizationApiAccess
    origin: OrganizationApiKeyOrigin | null
    clientName: string | null
    createdBy: { userId: string; email: string | null; name: string | null } | null
    createdAt: string
    expiresAt: string | null
    lastUsedAt: string | null
}
export type OrganizationWebhook = { id: string; name: string; url: string; events: string[]; enabled: boolean; createdAt: string }

// What the console of an organization reads on its own, a part at a time. `seatPrice`: the workspaces its plan pays for
// and the grid of their price, null where Stripe bills none.
export type ConsoleParts = {
    apiKeys: OrganizationApiKeyEntry[]
    webhooks: OrganizationWebhook[]
    seatPrice: { seats: number | null; tiers: WhiteLabelStripeTier[] | null }
}
export type ConsolePart = keyof ConsoleParts

export async function readConsolePart<Part extends ConsolePart>(_part: Part): Promise<ConsoleParts[Part]> {
    throw new Error(NO_ORGANIZATIONS)
}

// What an organization decides for one of its clients, a part at a time. `own`: set for that client alone,
// null while it follows a profile.
export type ClientSettings = {
    access: { profiles: AccessProfile[]; own: WorkspaceFeatures | null }
    models: { profiles: AiProfile[]; keys: OrganizationModelKey[]; own: WorkspaceModels & { catalog: CatalogEntry[]; defaultCapUsd: number | null; onKey: boolean }; openRouterModels: OpenRouterModel[] }
    aiData: { followsDefaults: boolean; settings: AiDataSettings }
    proApps: { apps: { slug: OrganizationAppSlug; slots: number; accounts: number; slotCents: number }[]; manual: boolean }
    replays: boolean
}
export type ClientSettingsPart = keyof ClientSettings

export async function readClientSettings<Part extends ClientSettingsPart>(_part: Part, _workspaceId: number): Promise<ClientSettings[Part]> {
    throw new Error(NO_ORGANIZATIONS)
}

// Who would be told: nobody runs organizations here.
export async function announceNewOrganization(_organization: NewOrganization): Promise<void> {}

// An agency bought its apps pack (`paid`), or asked for it while billed by hand. `duplicateOf`: the
// subscription its pack already holds, when `subscriptionId` paid for it a second time.
export type AppsPackNews = { organizationId: string; name: string; pack: string; interval: BillingInterval; email: string | null; paid: boolean; duplicateOf?: string; subscriptionId?: string }

export async function announceAppsPack(_news: AppsPackNews): Promise<void> {}
