// No 'server-only': the hourly check is a Trigger.dev task.
import { resolveMx } from 'node:dns/promises'
import type { EmailDomainProblem, EmailDomainStatus } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Resend } from 'resend'

import type { Database } from '@/app/api/database.types'
import { coworkerDomainOffer } from '@/ee/lib/billing/entitlement'
import { addOnResend, checkedRecently, checkOnResend, domainToAdd, forgetOnResend, ownerOfEmailDomain, PENDING_CHECKED_FOR_MS, recordsOf, requireResend, sweepEmailDomains, toProblem, toStatus, type EmailDomainRecord, type EmailDomainSweep } from '@/ee/services/email-domain-lifecycle'
import { getResendDomainsClient } from '@/lib/email/client'
import { AppError } from '@/lib/i18n/action-error'
import { selectAll, selectMany, selectMaybeSingle, selectSingle } from '@/supabase/supabase-helpers'

// The domain a workspace outside any organization puts its coworkers' addresses on (RER-1647). They
// move to it once Resend verified it for sending and receiving, and back to the shared domain when it
// fails or goes.

type Client = SupabaseClient<Database>
type DomainInsert = Database['public']['Tables']['workspace_email_domains']['Insert']
type DomainUpdate = Database['public']['Tables']['workspace_email_domains']['Update']

const DOMAIN_COLUMNS = ['id', 'workspace_id', 'domain', 'resend_domain_id', 'records', 'status', 'problem', 'verified_at', 'last_checked_at', 'created_at'] as const

type DomainRow = Pick<Database['public']['Tables']['workspace_email_domains']['Row'], (typeof DOMAIN_COLUMNS)[number]>

const UNIQUE_VIOLATION = '23505'
// The MX Resend asks for when it receives on a domain: one already there and none of these is a
// mailbox people read, which Resend's would take over.
const RESEND_MAIL_EXCHANGE = /(^|\.)(rmta\.net|amazonaws\.com|amazonses\.com|resend\.com)$/
const NO_RECORD = new Set(['ENODATA', 'ENOTFOUND'])

export type WorkspaceCoworkerDomain = { domain: string; status: EmailDomainStatus; problem: EmailDomainProblem | null; records: EmailDomainRecord[]; lastCheckedAt: string | null }

function viewOf(row: DomainRow): WorkspaceCoworkerDomain {
    return { domain: row.domain, status: toStatus(row.status), problem: toProblem(row.problem), records: recordsOf(row.records), lastCheckedAt: row.last_checked_at }
}

async function domainRowOf(supabase: Client, workspaceId: number): Promise<DomainRow | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_email_domains', DOMAIN_COLUMNS, { workspace_id: workspaceId })
    if (error) throw new Error(`Could not read the coworkers' domain of workspace ${workspaceId}: ${error.message}`)
    return data
}

export async function readWorkspaceCoworkerDomain(supabase: Client, workspaceId: number): Promise<WorkspaceCoworkerDomain | null> {
    const row = await domainRowOf(supabase, workspaceId)
    return row && viewOf(row)
}

// The domain its coworkers' addresses are on, once verified.
export async function verifiedWorkspaceCoworkerDomain(supabase: Client, workspaceId: number): Promise<string | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_email_domains', ['domain'] as const, { workspace_id: workspaceId, status: 'verified' })
    if (error) throw new Error(`Could not read the coworkers' domain of workspace ${workspaceId}: ${error.message}`)
    return data?.domain ?? null
}

async function requireOffered(supabase: Client, workspaceId: number): Promise<void> {
    const { data, error } = await selectSingle(supabase, 'workspaces', ['plan', 'subscription_status', 'organization_id'] as const, { id: workspaceId })
    if (error || !data) throw new Error(`Could not read the plan of workspace ${workspaceId}: ${error?.message ?? 'not found'}`)
    const offer = coworkerDomainOffer(data)
    if (offer === 'none') throw new AppError('emailDomainsUnavailable')
    if (offer === 'locked') throw new AppError('coworkerDomainNeedsPaidPlan')
}

// A domain whose mail already lands in a mailbox (Google Workspace, Outlook…) is refused: Resend's MX
// would take every address of it. A name that does not answer is let through, the check of its
// records follows anyway.
async function refuseReadMailbox(domain: string): Promise<void> {
    try {
        const exchanges = await resolveMx(domain)
        if (exchanges.some(({ exchange }) => !RESEND_MAIL_EXCHANGE.test(exchange.toLowerCase().replace(/\.$/, '')))) throw new AppError('coworkerDomainReceivesMail', { domain })
    } catch (err) {
        if (err instanceof AppError) throw err
        const code = (err as NodeJS.ErrnoException).code
        if (!code || !NO_RECORD.has(code)) console.warn('[coworker-domain] MX not read', domain, code)
    }
}

// One domain per workspace: changing it is removing the one it has first.
export async function setWorkspaceCoworkerDomain(supabase: Client, workspaceId: number, rawDomain: string): Promise<void> {
    await requireOffered(supabase, workspaceId)
    const resend = requireResend()
    const domain = domainToAdd(rawDomain)

    const owner = await ownerOfEmailDomain(supabase, domain)
    if (owner) throw new AppError('workspaceId' in owner && owner.workspaceId === workspaceId ? 'domainAlreadyAdded' : 'domainTaken')
    if (await domainRowOf(supabase, workspaceId)) throw new AppError('coworkerDomainAlreadySet')
    await refuseReadMailbox(domain)

    const created = await addOnResend(resend, domain, { receiving: true })
    const { error } = await supabase.from('workspace_email_domains').insert<DomainInsert>({ workspace_id: workspaceId, domain, resend_domain_id: created.resendDomainId, records: created.records, status: 'pending' })
    if (error) {
        await resend.domains.remove(created.resendDomainId)
        if (error.code === UNIQUE_VIOLATION) throw new AppError('coworkerDomainAlreadySet')
        throw new Error(error.message)
    }
}

async function requireDomainRow(supabase: Client, workspaceId: number): Promise<DomainRow> {
    const row = await domainRowOf(supabase, workspaceId)
    if (!row) throw new AppError('domainNotFound')
    return row
}

async function checkDomain(supabase: Client, resend: Resend, row: DomainRow, options: { askAgain: boolean }): Promise<EmailDomainStatus> {
    const update = await checkOnResend(resend, row, options)
    const { error } = await supabase.from('workspace_email_domains').update<DomainUpdate>(update).eq('id', row.id).eq('status', row.status)
    if (error) throw new Error(error.message)
    return update.status
}

// A click has Resend look at the DNS again; the page refreshing on its own only reads what Resend found.
export async function checkWorkspaceCoworkerDomain(supabase: Client, workspaceId: number, { askAgain = true }: { askAgain?: boolean } = {}): Promise<void> {
    await requireOffered(supabase, workspaceId)
    const row = await requireDomainRow(supabase, workspaceId)
    if (checkedRecently(row)) return
    await checkDomain(supabase, requireResend(), row, { askAgain })
}

// Taken off whatever the plan: a workspace that stopped paying still cleans up after itself.
export async function removeWorkspaceCoworkerDomain(supabase: Client, workspaceId: number): Promise<void> {
    const row = await requireDomainRow(supabase, workspaceId)
    await forgetOnResend(requireResend(), row.resend_domain_id)
    const { error } = await supabase.from('workspace_email_domains').delete().eq('id', row.id)
    if (error) throw new Error(error.message)
}

// Before a workspace goes, or joins an organization, whose own domain its coworkers then take.
export async function releaseWorkspaceCoworkerDomain(supabase: Client, workspaceId: number): Promise<void> {
    const row = await domainRowOf(supabase, workspaceId)
    if (!row) return
    const resend = getResendDomainsClient()
    if (resend) await forgetOnResend(resend, row.resend_domain_id)
    const { error } = await supabase.from('workspace_email_domains').delete().eq('id', row.id)
    if (error) throw new Error(error.message)
}

// The workspace each of these domains is the verified coworkers' domain of: a mail sent to one reaches
// that workspace's coworkers only.
export async function workspacesOfCoworkerDomains(supabase: Client, domains: string[]): Promise<Map<string, number>> {
    if (domains.length === 0) return new Map()
    const { data, error } = await selectMany(supabase, 'workspace_email_domains', ['domain', 'workspace_id'] as const, { domain: domains, status: 'verified' })
    if (error) throw new Error(`Could not read the workspaces of coworkers' domains: ${error.message}`)
    return new Map((data ?? []).map(row => [row.domain, row.workspace_id]))
}

// Every domain the addresses are on, and the recent ones still waiting for their records.
export async function checkWorkspaceCoworkerDomains(supabase: Client): Promise<EmailDomainSweep> {
    const resend = getResendDomainsClient()
    if (!resend) return { checked: 0, verified: [], lost: [], failed: [] }

    const since = new Date(Date.now() - PENDING_CHECKED_FOR_MS).toISOString()
    const [live, waiting] = await Promise.all([
        selectAll(supabase, 'workspace_email_domains', DOMAIN_COLUMNS, { status: 'verified' }, { column: 'created_at', ascending: true }),
        selectAll(supabase, 'workspace_email_domains', DOMAIN_COLUMNS, { status: ['pending', 'error'], created_at: { gte: since } }, { column: 'created_at', ascending: true }),
    ])
    const error = live.error ?? waiting.error
    if (error) throw new Error(error.message)
    return sweepEmailDomains([...(live.data ?? []), ...(waiting.data ?? [])], row => checkDomain(supabase, resend, row, { askAgain: false }))
}
