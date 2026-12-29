import type { EmailDomainProblem, EmailDomainStatus } from '@rerun/contracts'

import { AppError } from '@/lib/i18n/action-error'

// The install puts every coworker on the domain it chose (COWORKER_EMAIL_DOMAIN): no workspace has a
// domain of its own here. No 'server-only', like its Rerun Cloud twin: the hourly check is a task.

export type WorkspaceCoworkerDomain = {
    domain: string
    status: EmailDomainStatus
    problem: EmailDomainProblem | null
    records: { type: 'MX' | 'TXT' | 'CNAME'; name: string; value: string; priority: number | null }[]
    lastCheckedAt: string | null
}

export async function readWorkspaceCoworkerDomain(_workspaceId: number): Promise<WorkspaceCoworkerDomain | null> {
    return null
}

export async function verifiedWorkspaceCoworkerDomain(_workspaceId: number): Promise<string | null> {
    return null
}

export async function workspacesOfCoworkerDomains(_domains: string[]): Promise<Map<string, number>> {
    return new Map()
}

export async function setWorkspaceCoworkerDomain(_workspaceId: number, _domain: string): Promise<void> {
    throw new AppError('emailDomainsUnavailable')
}

export async function checkWorkspaceCoworkerDomain(_workspaceId: number, _options?: { askAgain?: boolean }): Promise<void> {
    throw new AppError('emailDomainsUnavailable')
}

export async function removeWorkspaceCoworkerDomain(_workspaceId: number): Promise<void> {
    throw new AppError('emailDomainsUnavailable')
}

export async function releaseWorkspaceCoworkerDomain(_workspaceId: number): Promise<void> {}
