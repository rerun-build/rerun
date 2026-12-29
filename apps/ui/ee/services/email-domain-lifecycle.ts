// No 'server-only': the hourly check is a Trigger.dev task.
import { EMAIL_DOMAIN_PROBLEMS, errorMessage, type EmailDomainProblem, type EmailDomainStatus } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { CreateDomainResponse, CreateDomainResponseSuccess, GetDomainResponseSuccess, Resend } from 'resend'

import type { Database, Json } from '@/app/api/database.types'
import { isReservedHostname, normalizeHostname } from '@/ee/lib/organizations/hostname'
import { canonicalHostname } from '@/lib/brand/host'
import { legacyRootDomains, organizationRootDomain } from '@/lib/brand/root-domain'
import { getResendDomainsClient } from '@/lib/email/client'
import { AppError } from '@/lib/i18n/action-error'
import { sharedPublishHostnames } from '@/lib/published/host'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// The life of a domain on Resend, whoever owns it: an organization (its emails, its coworkers'
// addresses) or a workspace (its coworkers' addresses). Each owner keeps its rows in its own table.

// A click does not ask Resend again this soon.
const CHECK_PACE_MS = 5_000
// Resend gives up on a domain whose records never showed after three days; so does the hourly check.
export const PENDING_CHECKED_FOR_MS = 7 * 24 * 60 * 60 * 1000

// What Resend says of a domain. The SDK the app runs predates receiving, and with it the statuses of a
// domain whose two capabilities are not verified alike.
type ResendDomainStatus = GetDomainResponseSuccess['status'] | 'partially_verified' | 'partially_failed' | 'not_found'
export type EmailDomainRecord = { type: 'MX' | 'TXT' | 'CNAME'; name: string; value: string; priority: number | null }

// The columns of a domain's row a check reads.
export type EmailDomainRow = { domain: string; resend_domain_id: string; status: string; last_checked_at: string | null }
// What a check writes over the row it read.
export type EmailDomainCheck = { status: EmailDomainStatus; problem: EmailDomainProblem | null; last_checked_at: string; records?: Json; verified_at?: string }

export function toStatus(value: string): EmailDomainStatus {
    return value === 'verified' || value === 'error' ? value : 'pending'
}

export function toProblem(value: string | null): EmailDomainProblem | null {
    return EMAIL_DOMAIN_PROBLEMS.find(problem => problem === value) ?? null
}

export function recordsOf(value: Json): EmailDomainRecord[] {
    if (!Array.isArray(value)) return []
    return value.flatMap(item => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return []
        const { type, name, value: content, priority } = item
        if ((type !== 'MX' && type !== 'TXT' && type !== 'CNAME') || typeof name !== 'string' || typeof content !== 'string') return []
        return [{ type, name, value: content, priority: typeof priority === 'number' ? priority : null }]
    })
}

function resendRecords(records: GetDomainResponseSuccess['records']): EmailDomainRecord[] {
    return records.map(record => ({ type: record.type, name: record.name, value: record.value, priority: record.priority ?? null }))
}

export function requireResend(): Resend {
    const resend = getResendDomainsClient()
    if (!resend) throw new AppError('emailDomainsUnavailable')
    return resend
}

// A domain as typed, in the form it is stored in, refused when it is not one or names Rerun.
export function domainToAdd(rawDomain: string): string {
    const domain = normalizeHostname(rawDomain)
    if (!domain) throw new AppError('domainInvalid')
    if (isReservedHostname(domain, [organizationRootDomain(), ...legacyRootDomains(), ...sharedPublishHostnames(), canonicalHostname()])) throw new AppError('domainReserved')
    return domain
}

// Who already has this domain for its emails or its coworkers: an organization, or a workspace. A
// domain is one owner's, whatever it is used for.
export async function ownerOfEmailDomain(supabase: SupabaseClient<Database>, domain: string): Promise<{ organizationId: string } | { workspaceId: number } | null> {
    const [organization, workspace] = await Promise.all([
        selectMaybeSingle(supabase, 'organization_email_domains', ['organization_id'] as const, { domain }),
        selectMaybeSingle(supabase, 'workspace_email_domains', ['workspace_id'] as const, { domain }),
    ])
    const error = organization.error ?? workspace.error
    if (error) throw new Error(`Could not read who has domain ${domain}: ${error.message}`)
    if (organization.data) return { organizationId: organization.data.organization_id }
    if (workspace.data) return { workspaceId: workspace.data.workspace_id }
    return null
}

// Received on as well as sent from: Resend adds the MX of its inbound servers to the records to publish.
async function createOnResend(resend: Resend, domain: string, { receiving }: { receiving: boolean }): Promise<CreateDomainResponse> {
    if (!receiving) return resend.domains.create({ name: domain, region: 'eu-west-1' })
    return resend.post<CreateDomainResponseSuccess>('/domains', { name: domain, region: 'eu-west-1', capabilities: { sending: 'enabled', receiving: 'enabled' } })
}

// The domain added on Resend, and the records it asks to publish.
export async function addOnResend(resend: Resend, domain: string, options: { receiving: boolean }): Promise<{ resendDomainId: string; records: EmailDomainRecord[] }> {
    const { data: created, error } = await createOnResend(resend, domain, options)
    if (error && /already/i.test(error.message)) throw new AppError('domainTaken')
    if (error || !created) throw new Error(`Resend refused domain ${domain}: ${error?.message ?? 'no answer'}`)
    return { resendDomainId: created.id, records: resendRecords(created.records) }
}

export async function forgetOnResend(resend: Resend, resendDomainId: string): Promise<void> {
    const { error } = await resend.domains.remove(resendDomainId)
    if (error && error.name !== 'not_found') throw new Error(`Resend kept domain ${resendDomainId}: ${error.message}`)
}

export function checkedRecently(row: EmailDomainRow): boolean {
    return row.last_checked_at !== null && Date.now() - Date.parse(row.last_checked_at) < CHECK_PACE_MS
}

// What Resend says of a domain. A verified one Resend only fails to reach for a while keeps sending. A
// domain sent from and received on is verified once both are: one of them failing fails it.
export function nextEmailDomainState(status: EmailDomainStatus, resendStatus: ResendDomainStatus): { status: EmailDomainStatus; problem: EmailDomainProblem | null } {
    if (resendStatus === 'not_found') return { status: 'error', problem: 'removed' }
    if (resendStatus === 'verified') return { status: 'verified', problem: null }
    if (resendStatus === 'failed' || resendStatus === 'partially_failed') return { status: 'error', problem: 'records' }
    if (resendStatus === 'temporary_failure') return status === 'verified' ? { status, problem: null } : { status: 'pending', problem: 'records' }
    return { status: status === 'verified' ? status : 'pending', problem: null }
}

// What Resend says of the domain now, as the columns to write over the row that was read: of two
// checks at once, the later one then decides nothing on what the first just changed. `askAgain` has
// Resend look at the DNS now rather than on its own pace.
export async function checkOnResend(resend: Resend, row: EmailDomainRow, { askAgain }: { askAgain: boolean }): Promise<EmailDomainCheck> {
    const status = toStatus(row.status)
    if (askAgain && status !== 'verified') await resend.domains.verify(row.resend_domain_id)
    const { data, error } = await resend.domains.get(row.resend_domain_id)
    if (error && error.name !== 'not_found') throw new Error(`Resend could not read domain ${row.domain}: ${error.message}`)

    const now = new Date().toISOString()
    const next = nextEmailDomainState(status, (data?.status as ResendDomainStatus | undefined) ?? 'not_found')
    return { ...next, last_checked_at: now, ...(data ? { records: resendRecords(data.records) } : {}), ...(next.status === 'verified' && status !== 'verified' ? { verified_at: now } : {}) }
}

export type EmailDomainSweep = { checked: number; verified: string[]; lost: string[]; failed: string[] }

// Checks each row in turn, one failing leaving the others to their check.
export async function sweepEmailDomains<Row extends EmailDomainRow>(rows: Row[], check: (row: Row) => Promise<EmailDomainStatus>): Promise<EmailDomainSweep> {
    const sweep: EmailDomainSweep = { checked: 0, verified: [], lost: [], failed: [] }
    for (const row of rows) {
        try {
            const status = await check(row)
            sweep.checked++
            if (status === 'verified' && row.status !== 'verified') sweep.verified.push(row.domain)
            if (status !== 'verified' && row.status === 'verified') sweep.lost.push(row.domain)
        } catch (err) {
            sweep.failed.push(`${row.domain}: ${errorMessage(err)}`)
        }
    }
    return sweep
}
