import type { StatusDotTone } from '@rerun/ui/primitives'
import type { EmailDomainProblem } from '@rerun/contracts'

import type { DnsRecord } from '@/components/domains/DnsRecordFields'
import type { DomainProblem } from '@/ee/lib/organizations/domain-state'

import type { ConsoleDomain, ConsoleEmailDomain } from '../types'

// `lost`: still served, but its DNS no longer points here.
type SetupStage = 'waiting' | 'live' | 'lost'

// What setting a domain up reads the same, whatever goes through it.
export type SetupDomain = { hostname: string; stage: SetupStage; problem: DomainProblem | EmailDomainProblem | null; error: string | null; records: DnsRecord[]; lastCheckedAt: string | null }

// A DNS that did not answer once says nothing against a domain that was live, nor for one already seen elsewhere.
export function setupOf({ hostname, status, problem, failing, error, records, lastCheckedAt }: ConsoleDomain): SetupDomain {
    const stage = status !== 'active' ? 'waiting' : failing || (problem && problem !== 'lookupFailed') ? 'lost' : 'live'
    return { hostname, stage, problem, error, records, lastCheckedAt }
}

export function emailSetupOf({ domain, status, problem, error, records, lastCheckedAt }: ConsoleEmailDomain): SetupDomain {
    return { hostname: domain, stage: status === 'verified' ? 'live' : 'waiting', problem, error, records, lastCheckedAt }
}

export type SetupStatus = 'checking' | 'pending' | 'fix' | 'failed' | 'taken' | 'live'

export const STATUS_TONE: Record<SetupStatus, StatusDotTone> = { checking: 'muted', pending: 'attention', fix: 'destructive', failed: 'warning', taken: 'destructive', live: 'success' }

export function setupStatusOf({ stage, problem }: SetupDomain, checking: boolean): SetupStatus {
    if (checking) return 'checking'
    if (stage === 'live') return 'live'
    if (problem === 'lookupFailed' && stage !== 'lost') return 'failed'
    if (problem === 'taken') return 'taken'
    return problem ? 'fix' : 'pending'
}

// The app domain its clients are shown: the one being served first, then the one that stopped, then the one being set up.
export function leadingDomain(domains: readonly ConsoleDomain[]): ConsoleDomain | null {
    const at = (stage: SetupStage) => domains.find(domain => setupOf(domain).stage === stage)
    return at('live') ?? at('lost') ?? domains[0] ?? null
}

// The names under which the checks of the two mail domains are pending.
export const EMAIL_DOMAIN_CHECK = 'email'
export const COWORKER_EMAIL_DOMAIN_CHECK = 'coworker-email'
