import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { WHITE_LABEL_MIN_WORKSPACES } from '@rerun/contracts'
import { isLocale, type Locale } from '@rerun/i18n'
import { after } from 'next/server'

import { UnauthenticatedError } from '@/app/api/_auth/errors'
import type { Database } from '@/app/api/database.types'
import { isOrganizationName, ORGANIZATION_NAME_MAX } from '@/ee/lib/organizations/names'
import { EXISTING_ACCOUNT, type OrganizationKind, type OrganizationSource } from '@/ee/lib/organizations/signup-answers'
import { MAX_SLUG_LENGTH, slugProblem, suggestSlug } from '@/ee/lib/organizations/slugs'
import { welcomeOrganization } from '@/ee/services/organization-billing-notices.service'
import type { OrganizationContext } from '@/ee/services/organization-context.service'
import { realEmail } from '@/lib/auth/placeholder-email'
import { AppError } from '@/lib/i18n/action-error'
import { requestLocale } from '@/lib/i18n/request-locale'
import { randomUuid } from '@/lib/random-uuid'
import { UNIQUE_VIOLATION } from '@/supabase/error-codes'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getSessionIdentity } from '@/supabase/session/getServerSession'
import { selectCount, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'

// An agency opens its organization alone, without a card: an account, a name, what it does and where it
// found Rerun. The organization holds no client until its trial starts (organization-activation.service).

type Client = SupabaseClient<Database>
type OrganizationInsert = Database['public']['Tables']['organizations']['Insert']
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']
type MemberInsert = Database['public']['Tables']['organization_members']['Insert']
type CheckoutStartInsert = Database['public']['Tables']['organization_checkout_starts']['Insert']

// A slug another organization already has gets `-2`, `-3`... Far more than ever needed.
const SLUG_ATTEMPTS = 20

type StartingAccount = { userId: string; email: string | null }

// Signed in for real: an anonymous visitor would open an organization nobody could open again.
export async function requireStartingAccount(): Promise<StartingAccount> {
    if (!ORGANIZATIONS_ENABLED) throw new UnauthenticatedError()
    const identity = await getSessionIdentity()
    if (!identity || identity.is_anonymous) throw new UnauthenticatedError()
    return { userId: identity.id, email: realEmail(identity.email) }
}

type OwnedOrganization = { id: string; name: string; status: string; billing: string }

// The organization this account already owns, the oldest: the form sends it to its console instead.
export async function ownedOrganization(supabase: Client, userId: string): Promise<OwnedOrganization | null> {
    const { data: memberships, error } = await selectMany(supabase, 'organization_members', ['organization_id'] as const, { user_id: userId, role: 'owner' }, { column: 'created_at' }, 1)
    if (error) throw new Error(error.message)
    const organizationId = memberships?.[0]?.organization_id
    if (!organizationId) return null
    const { data, error: unread } = await selectMaybeSingle(supabase, 'organizations', ['id', 'name', 'status', 'billing'] as const, { id: organizationId })
    if (unread) throw new Error(unread.message)
    return data
}

function assertOrganizationName(name: string): void {
    if (!isOrganizationName(name)) throw new AppError('organizationNameInvalid', { max: ORGANIZATION_NAME_MAX })
}

// The address the name gives, as it is: `insertOrganization` makes it free with `-2`, `-3`... A name that
// gives none (a brand's, a word of ours, too short, another alphabet) gets `org-` and a few random characters.
const addressOfName = (name: string) => suggestSlug(name) || `org-${randomUuid().slice(0, 6)}`

function slugCandidate(slug: string, attempt: number): string {
    if (attempt === 0) return slug
    const suffix = `-${attempt + 1}`
    return `${slug.slice(0, MAX_SLUG_LENGTH - suffix.length).replace(/(?<!-)-+$/, '')}${suffix}`
}

// `raced`: read after a write another one won, for a caller whose row may be the one that took the place.
export async function insertOrganization(supabase: Client, row: OrganizationInsert, raced: () => Promise<string | null> = async () => null): Promise<{ organizationId: string; created: boolean }> {
    for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt++) {
        const slug = slugCandidate(row.slug, attempt)
        if (slugProblem(slug)) continue
        const { data, error } = await supabase
            .from('organizations')
            .insert<OrganizationInsert>({ ...row, slug })
            .select('id')
            .single()
        if (data) return { organizationId: data.id, created: true }
        if (error?.code !== UNIQUE_VIOLATION) throw new Error(error?.message ?? 'The organization was not written')
        const winner = await raced()
        if (winner) return { organizationId: winner, created: false }
    }
    throw new Error(`No free address left for ${row.slug}`)
}

export async function addOwner(supabase: Client, organizationId: string, userId: string): Promise<boolean> {
    const { data: account } = await selectMaybeSingle(supabase, 'users', ['id'] as const, { id: userId, deleted_at: { isNull: true } })
    if (!account) return false
    const { error } = await supabase.from('organization_members').upsert<MemberInsert>({ organization_id: organizationId, user_id: userId, role: 'owner' }, { onConflict: 'organization_id,user_id', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
    return true
}

export async function hasNoTeam(supabase: Client, organizationId: string): Promise<boolean> {
    const { data, error } = await selectCount(supabase, 'organization_members', { organization_id: organizationId })
    if (error || data === null) throw new Error(error?.message ?? 'Could not count the team')
    return data === 0
}

// `source`: null for an account that was already on Rerun, whose own sign-up says where it came from.
type OrganizationAnswers = { name: string; kind: OrganizationKind; source: OrganizationSource | null; sourceDetail: string | null }

// Opened once per account: a second click, or a second tab, answers the organization already there.
// Its billing is written in full, since the defaults of the table are those of an organization the team
// bills by hand.
export async function openOrganization({ name: typed, kind, source, sourceDetail }: OrganizationAnswers): Promise<{ organizationId: string; created: boolean }> {
    const account = await requireStartingAccount()
    const name = typed.trim()
    assertOrganizationName(name)

    const supabase = createServiceRoleClient()
    const owned = await ownedOrganization(supabase, account.userId)
    if (owned) return { organizationId: owned.id, created: false }

    const { organizationId } = await insertOrganization(supabase, { name, slug: addressOfName(name), billing: 'stripe', max_workspaces: 0, org_kind: kind, org_source: source ?? EXISTING_ACCOUNT, org_source_detail: sourceDetail?.trim() || null })
    try {
        if (!(await addOwner(supabase, organizationId, account.userId))) throw new UnauthenticatedError()
    } catch (err) {
        await removeUnopened(supabase, organizationId)
        throw err
    }
    const first = await ownedOrganization(supabase, account.userId)
    if (first && first.id !== organizationId) {
        await removeUnopened(supabase, organizationId)
        return { organizationId: first.id, created: false }
    }
    await recordTrialWaiting(supabase, { userId: account.userId, organizationId, name, workspaces: WHITE_LABEL_MIN_WORKSPACES })
    const locale = await requestLocale()
    after(() => welcome(supabase, organizationId, isLocale(locale) ? locale : undefined))
    return { organizationId, created: true }
}

async function welcome(supabase: Client, organizationId: string, locale: Locale | undefined): Promise<void> {
    await welcomeOrganization(supabase, organizationId, locale).catch(err => console.error('[organizations] the welcome email did not leave', organizationId, err))
}

// Only one nothing was ever paid for.
async function removeUnopened(supabase: Client, organizationId: string): Promise<void> {
    const { error } = await supabase.from('organizations').delete().eq('id', organizationId).is('stripe_subscription_id', null)
    if (error) console.error('[organizations] an organization opened twice, or without its owner, was not removed', organizationId, error)
}

// What the reminders of a trial not started read (ee/lib/lifecycle, `organization_checkout_*`). Never in
// the way: without the row, the agency only misses its reminder.
async function recordTrialWaiting(supabase: Client, { userId, organizationId, name, workspaces }: { userId: string; organizationId: string; name: string; workspaces: number }): Promise<void> {
    const { error } = await supabase
        .from('organization_checkout_starts')
        .upsert<CheckoutStartInsert>({ user_id: userId, organization_id: organizationId, name, workspaces, client: null, started_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) console.error('[organizations] a trial not started was not recorded, its reminders will not go', userId, error)
}

// The agency chose to stay on the address it has: the step is over, and a domain can still be added later.
export async function skipDomainStep({ supabase, organization }: OrganizationContext): Promise<void> {
    const { error } = await supabase.from('organizations').update<OrganizationUpdate>({ domain_step_skipped_at: new Date().toISOString() }).eq('id', organization.id).is('domain_step_skipped_at', null)
    if (error) throw new Error(error.message)
}
