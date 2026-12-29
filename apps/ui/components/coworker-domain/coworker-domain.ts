import { trimEndMatching, type AddressedCoworker, type EmailDomainStatus } from '@rerun/contracts'
import type { DnsRecord } from '@/components/domains/DnsRecordFields'

// The workspace's own domain for its coworkers' addresses, as far as it got.
export type CoworkerDomain = {
    domain: string
    status: EmailDomainStatus
    records: DnsRecord[]
    lastCheckedAt: string | null
    // What the last check found wrong, already worded.
    problem: string | null
}

type CoworkerDomainResult = { ok: true } | { ok: false; error: string }

export type CoworkerDomainViewProps = {
    sharedDomain: string
    domain: CoworkerDomain | null
    coworkers: AddressedCoworker[]
    checking: boolean
    // Why a domain cannot be added or checked here: a plan not paid for. Removing it always can.
    blockReason?: string
    // Offers the plan that lifts `blockReason`, from the greyed button.
    onUpgrade?: () => void
    onAdd: (domain: string) => Promise<CoworkerDomainResult>
    onCheck: () => void
    onRemove: () => void
}

const HOSTNAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

// A domain as typed, made storable, and whether it is one.
export function readCoworkerDomain(typed: string): { domain: string; valid: boolean } {
    const domain = trimEndMatching(
        typed
            .trim()
            .toLowerCase()
            .replace(/^[a-z]+:\/\//, '')
            .replace(/^@/, ''),
        /[/.]/,
    )
    return { domain, valid: HOSTNAME.test(domain) }
}
