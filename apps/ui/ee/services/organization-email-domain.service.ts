// No 'server-only': the hourly check is a Trigger.dev task.
import type { EmailDomainProblem, EmailDomainStatus } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Resend } from 'resend'

import type { Database } from '@/app/api/database.types'
import { forgetOrganizationBrands } from '@/ee/services/organization-brand.service'
import type { OrganizationContext } from '@/ee/services/organization-context.service'
import { addOnResend, checkedRecently, ownerOfEmailDomain, checkOnResend, domainToAdd, forgetOnResend, PENDING_CHECKED_FOR_MS, recordsOf, requireResend, sweepEmailDomains, toProblem, toStatus, type EmailDomainRecord, type EmailDomainSweep } from '@/ee/services/email-domain-lifecycle'
import { getResendDomainsClient } from '@/lib/email/client'
import { addressOnDomain, coworkerEmailDomain, organizationSenderAddress, sharedOrganizationEmailDomain } from '@/lib/email/sender'
import { AppError } from '@/lib/i18n/action-error'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type EmailDomainInsert = Database['public']['Tables']['organization_email_domains']['Insert']
type EmailDomainUpdate = Database['public']['Tables']['organization_email_domains']['Update']

const EMAIL_DOMAIN_COLUMNS = ['id', 'organization_id', 'purpose', 'domain', 'resend_domain_id', 'records', 'status', 'problem', 'verified_at', 'last_checked_at', 'created_at'] as const

type EmailDomainRow = Pick<Database['public']['Tables']['organization_email_domains']['Row'], (typeof EMAIL_DOMAIN_COLUMNS)[number]>

const UNIQUE_VIOLATION = '23505'

// `sending`: the organization's emails leave from it. `coworkers`: its coworkers' addresses are on it,
// so it receives too.
export type EmailDomainPurpose = 'sending' | 'coworkers'
export type OrganizationEmailDomain = { domain: string; address: string; status: EmailDomainStatus; problem: EmailDomainProblem | null; records: EmailDomainRecord[]; lastCheckedAt: string | null }

function viewOf(row: EmailDomainRow): OrganizationEmailDomain {
    return { domain: row.domain, address: addressOnDomain(row.domain), status: toStatus(row.status), problem: toProblem(row.problem), records: recordsOf(row.records), lastCheckedAt: row.last_checked_at }
}

export async function readOrganizationEmailDomain({ supabase, organization }: OrganizationContext, purpose: EmailDomainPurpose = 'sending'): Promise<OrganizationEmailDomain | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'organization_email_domains', EMAIL_DOMAIN_COLUMNS, { organization_id: organization.id, purpose })
    if (error) throw new Error(error.message)
    return data && viewOf(data)
}

// `address` is what the emails leave from today, `available` whether a domain of their own may be added here.
export type OrganizationEmailSending = { domain: OrganizationEmailDomain | null; address: string; available: boolean }

export async function readOrganizationEmailSending(ctx: OrganizationContext): Promise<OrganizationEmailSending> {
    const domain = await readOrganizationEmailDomain(ctx)
    return { domain, address: organizationSenderAddress(domain?.status === 'verified' ? domain.domain : null), available: getResendDomainsClient() !== null }
}

// `current` is the domain its coworkers' addresses are on today: its own once verified, else the shared
// one. Null where coworkers have no address, and for an organization that would only get Rerun's.
export type OrganizationCoworkerEmail = { domain: OrganizationEmailDomain | null; current: string; available: boolean }

export async function readOrganizationCoworkerEmail(ctx: OrganizationContext): Promise<OrganizationCoworkerEmail | null> {
    if (!coworkerEmailDomain()) return null
    const domain = await readOrganizationEmailDomain(ctx, 'coworkers')
    const current = domain?.status === 'verified' ? domain.domain : sharedOrganizationEmailDomain()
    if (!current && !domain) return null
    return { domain, current: current ?? '', available: getResendDomainsClient() !== null }
}

// One domain per organization and purpose: changing it is removing the one it has first.
export async function setOrganizationEmailDomain({ supabase, organization }: OrganizationContext, rawDomain: string, purpose: EmailDomainPurpose = 'sending'): Promise<void> {
    const resend = requireResend()
    const domain = domainToAdd(rawDomain)

    const owner = await ownerOfEmailDomain(supabase, domain)
    if (owner) throw new AppError('organizationId' in owner && owner.organizationId === organization.id ? 'domainAlreadyAdded' : 'domainTaken')
    const { data: own, error: ownError } = await selectMaybeSingle(supabase, 'organization_email_domains', ['id'] as const, { organization_id: organization.id, purpose })
    if (ownError) throw new Error(ownError.message)
    if (own) throw new AppError('emailDomainAlreadySet')

    const created = await addOnResend(resend, domain, { receiving: purpose === 'coworkers' })

    const { error } = await supabase.from('organization_email_domains').insert<EmailDomainInsert>({
        organization_id: organization.id,
        purpose,
        domain,
        resend_domain_id: created.resendDomainId,
        records: created.records,
        status: 'pending',
    })
    if (error) {
        await resend.domains.remove(created.resendDomainId)
        if (error.code === UNIQUE_VIOLATION) throw new AppError('emailDomainAlreadySet')
        throw new Error(error.message)
    }
}

async function requireEmailDomain({ supabase, organization }: OrganizationContext, purpose: EmailDomainPurpose): Promise<EmailDomainRow> {
    const { data, error } = await selectMaybeSingle(supabase, 'organization_email_domains', EMAIL_DOMAIN_COLUMNS, { organization_id: organization.id, purpose })
    if (error) throw new Error(error.message)
    if (!data) throw new AppError('domainNotFound')
    return data
}

export async function removeOrganizationEmailDomain(ctx: OrganizationContext, purpose: EmailDomainPurpose = 'sending'): Promise<void> {
    const row = await requireEmailDomain(ctx, purpose)
    await forgetOnResend(requireResend(), row.resend_domain_id)
    const { error } = await ctx.supabase.from('organization_email_domains').delete().eq('id', row.id)
    if (error) throw new Error(error.message)
    forgetOrganizationBrands()
}

// Before an organization goes: its rows leave with it, the domains Resend keeps for it would not.
export async function releaseOrganizationEmailDomain(supabase: Client, organizationId: string): Promise<void> {
    const { data, error } = await selectMany(supabase, 'organization_email_domains', ['resend_domain_id'] as const, { organization_id: organizationId })
    if (error) throw new Error(error.message)
    const resend = getResendDomainsClient()
    if (resend) for (const row of data ?? []) await forgetOnResend(resend, row.resend_domain_id)
}

export async function checkOrganizationEmailDomain(ctx: OrganizationContext, purpose: EmailDomainPurpose = 'sending'): Promise<void> {
    const row = await requireEmailDomain(ctx, purpose)
    if (checkedRecently(row)) return
    await checkEmailDomain(ctx.supabase, requireResend(), row, { askAgain: true })
}

async function checkEmailDomain(supabase: Client, resend: Resend, row: EmailDomainRow, options: { askAgain: boolean }): Promise<EmailDomainStatus> {
    const update = await checkOnResend(resend, row, options)
    const { error } = await supabase.from('organization_email_domains').update<EmailDomainUpdate>(update).eq('id', row.id).eq('status', row.status)
    if (error) throw new Error(error.message)
    if (update.status !== toStatus(row.status)) forgetOrganizationBrands()
    return update.status
}

// The organization each of these domains is the coworkers' domain of, once verified: a mail sent to one
// reaches that organization's workspaces only.
export async function organizationsOfCoworkerDomains(supabase: Client, domains: string[]): Promise<Map<string, string>> {
    if (domains.length === 0) return new Map()
    const { data, error } = await selectMany(supabase, 'organization_email_domains', ['domain', 'organization_id'] as const, { domain: domains, purpose: 'coworkers', status: 'verified' })
    if (error) throw new Error(`Could not read the organizations of coworkers' domains: ${error.message}`)
    return new Map((data ?? []).map(row => [row.domain, row.organization_id]))
}

// Every domain sent from, and the recent ones still waiting for their records.
export async function checkOrganizationEmailDomains(supabase: Client): Promise<EmailDomainSweep> {
    const resend = getResendDomainsClient()
    if (!resend) return { checked: 0, verified: [], lost: [], failed: [] }

    const since = new Date(Date.now() - PENDING_CHECKED_FOR_MS).toISOString()
    const [sent, waiting] = await Promise.all([
        selectAll(supabase, 'organization_email_domains', EMAIL_DOMAIN_COLUMNS, { status: 'verified' }, { column: 'created_at', ascending: true }),
        selectAll(supabase, 'organization_email_domains', EMAIL_DOMAIN_COLUMNS, { status: ['pending', 'error'], created_at: { gte: since } }, { column: 'created_at', ascending: true }),
    ])
    const error = sent.error ?? waiting.error
    if (error) throw new Error(error.message)
    return sweepEmailDomains([...(sent.data ?? []), ...(waiting.data ?? [])], row => checkEmailDomain(supabase, resend, row, { askAgain: false }))
}
