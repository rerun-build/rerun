import type { EmailDomainProblem, OrganizationTemplateReach, OrganizationTemplateReachKind } from '@rerun/contracts'

import type { DomainProblem, DomainStatus } from '@/ee/lib/organizations/domain-state'
import type { OrganizationMachineState, OrganizationWorkspaceStatus } from '@/ee/lib/organizations/workspace-state'
import type { OrganizationCoworker } from '@/ee/services/organization-workspaces.service'
import type { CreditMovement as OrganizationCreditMovement } from '@/ee/services/organization-credit.service'
import type { DnsRecord } from '@/components/domains/DnsRecordFields'
import type { Refusal } from '@/hooks/useErrorText'

export type ConsoleSection = 'workspaces' | 'templates' | 'roles' | 'access' | 'models' | 'credit' | 'team' | 'brand' | 'domains' | 'api' | 'billing' | 'apps' | 'expert'

export type OrganizationRole = 'owner' | 'admin'

export type SuspendedBy = 'billing' | 'rerun'

export type OrganizationIdentity = { name: string; iconUrl: string | null }

// Why the whole page is read only, when it is.
export type WriteBlock = 'suspended' | 'ownerOnly'

export type ConsoleRefusal = { ok: false } & Refusal

export type ConsoleResult<Answer = unknown> = ({ ok: true } & Answer) | ConsoleRefusal

// `inviteUrl` comes back where no email leaves: the link is then handed over by hand.
export type InviteAnswer = { inviteUrl?: string }

export type ConsoleWorkspaceStatus = 'active' | 'archived' | 'archiving' | 'restoring' | 'provisioning' | 'outOfCredit' | 'suspended'

export type ConsoleWorkspace = {
    id: number
    name: string
    iconUrl: string | null
    status: ConsoleWorkspaceStatus
    memberCount: number
    coworkerCount: number
    coworkers: OrganizationCoworker[]
    pendingAdmin: { invitationId: string; email: string; expired: boolean } | null
    creditMicros: number
    // False when its organization never gave it credit: it runs on its people's own Claude or ChatGPT.
    creditGiven: boolean
    spentPerDayMicros: number
    machine: OrganizationMachineState
    diskPercent: number | null
    lastActivityAt: string | null
}

export type ConsolePerson<Role extends string> = { userId: string; name: string | null; email: string | null; photo: string | null; role: Role; isSelf: boolean }

export type ConsoleInvitation = { id: string; email: string; role?: string }

export type CreditMovement = Pick<OrganizationCreditMovement, 'id' | 'kind' | 'workspaceName' | 'actorName' | 'note' | 'micros' | 'reversed' | 'reversalOf' | 'createdAt'>

// `requestId` is the same for every send of the same transfer: a double click moves the credit once.
export type CreditTransfer = { workspaceId: number; credits: number; requestId: string }

type MachineState = OrganizationMachineState | 'stopped'

export type ConsoleMachine = { state: MachineState; disk: { usedMb: number; totalMb: number } | null }

export type BrandFields = { name: string; color: string; supportEmail: string; docsUrl: string; termsUrl: string; privacyUrl: string; billingUrl: string }

// `error` is its `problem` in the language of the person.
export type ConsoleDomain = { id: string; hostname: string; status: DomainStatus; problem: DomainProblem | null; failing: boolean; error: string | null; records: DnsRecord[]; lastCheckedAt: string | null }

export type ConsoleEmailDomain = { domain: string; address: string; status: 'pending' | 'verified' | 'error'; problem: EmailDomainProblem | null; error: string | null; records: DnsRecord[]; lastCheckedAt: string | null }

// `address` is what the emails leave from today, `available` whether a domain of their own may be added here.
export type ConsoleEmailSending = { domain: ConsoleEmailDomain | null; address: string; available: boolean }

// `current` is the domain its coworkers' addresses are on today.
export type ConsoleCoworkerEmail = { domain: ConsoleEmailDomain | null; current: string; available: boolean }

// Who may install a template of the agency: its own team only, every client workspace, or a few.
export type TemplateReach = OrganizationTemplateReach

export type TemplateReachKind = OrganizationTemplateReachKind

// Why a template did not reach a client: what the client is, or what became of the install.
export type TemplateInstallProblem = 'archived' | 'suspended' | 'restoring' | 'machine' | 'outdated' | 'empty' | 'stopped' | 'partial' | 'failed'

export type ConsoleTemplateInstall = { workspaceId: number } & ({ status: 'waiting'; problem: null } | { status: 'failed'; problem: TemplateInstallProblem })

export type ConsoleTemplate = {
    id: string
    name: string
    description: string
    coworkers: Pick<OrganizationCoworker, 'id' | 'name' | 'look'>[]
    // The workspace it was captured from, gone when that workspace was deleted since.
    source: { id: number; name: string } | null
    reach: TemplateReach
    // The clients that have it, then those it is on its way to or could not reach.
    installedIn: number[]
    installs: ConsoleTemplateInstall[]
    // The template of Rerun's library it is a copy of.
    originTemplateId: string | null
    capturedAt: string
    // The install instructions of the Chief of Staff, null when it is asked nothing.
    chiefOfStaffInstall: string | null
}

// One word for where a workspace stands: what its organization did to it, then its machine, then its
// credit. `provisioning` until someone uses it, which is what takes it a machine. One never given credit
// runs on its own AI: an empty balance is how it is meant to be, not a workspace out of credit.
export function consoleStatusOf(workspace: { status: OrganizationWorkspaceStatus; machine: OrganizationMachineState; leftMicros: number; creditGiven: boolean }): ConsoleWorkspaceStatus {
    const { status, machine, leftMicros, creditGiven } = workspace
    if (status === 'suspended') return 'suspended'
    if (machine === 'archiving' || machine === 'restoring') return machine
    if (status === 'archived') return 'archived'
    if (machine === 'none') return 'provisioning'
    return leftMicros > 0 || !creditGiven ? 'active' : 'outOfCredit'
}

// It can be opened and given credit.
export function isOpenable(status: ConsoleWorkspaceStatus): boolean {
    return status === 'active' || status === 'outOfCredit' || status === 'provisioning'
}

// Something is happening to it: the next change waits.
export function isBusy(status: ConsoleWorkspaceStatus): boolean {
    return status === 'archiving' || status === 'restoring'
}

// It holds one of the places the organization pays for: an archived workspace frees its own.
export function holdsPlace(status: ConsoleWorkspaceStatus): boolean {
    return status !== 'archived' && status !== 'archiving'
}
