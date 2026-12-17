import type { OrganizationCredit } from '@/ee/services/organization-credit.service'
import type { OrganizationDomain } from '@/ee/services/organization-domains.service'
import type { EmailDomainProblem, OrganizationEmailDomain } from '@/ee/services/organization-email-domain.service'
import type { DomainProblem } from '@/ee/lib/organizations/domain-state'
import type { OrganizationTeam } from '@/ee/services/organization-team.service'
import type { OrganizationWorkspaceDetail, OrganizationWorkspaceSummary } from '@/ee/services/organization-workspaces.service'
import type { MemberEntry, InviteEntry } from '@/app/api/_services/members.service'
import type { WorkspaceRoleEntry } from '@/app/api/_services/roles.service'

import { consoleStatusOf, type ConsoleDomain, type ConsoleEmailDomain, type ConsoleInvitation, type ConsoleMachine, type ConsolePerson, type ConsoleWorkspace, type OrganizationRole } from './types'
import type { MachinePerformance } from './MachineSection'

// What the services answer, as the views draw it.

export function consoleWorkspaceOf(summary: OrganizationWorkspaceSummary, unnamed: string): ConsoleWorkspace {
    const { id, name, iconUrl, memberCount, coworkerCount, coworkers, pendingAdmin, leftMicros, creditGiven, spentPerDayMicros, machine, diskPercent, lastActiveAt } = summary
    return { id, name: name || unnamed, iconUrl, status: consoleStatusOf(summary), memberCount, coworkerCount, coworkers, pendingAdmin, creditMicros: leftMicros, creditGiven, spentPerDayMicros, machine, diskPercent, lastActivityAt: lastActiveAt }
}

export function consoleMachineOf({ machine, hardware }: OrganizationWorkspaceDetail): ConsoleMachine {
    return { state: machine === 'running' && hardware?.running === false ? 'stopped' : machine, disk: hardware?.disk ?? null }
}

// Until the machine has run, there is no day to draw; once it has, a day it was never full is all zeros.
export function consoleMachinePerformanceOf({ sizing: { reading, saturation } }: OrganizationWorkspaceDetail): MachinePerformance {
    return { reading, hours: saturation?.hours ?? (reading ? Array<number>(24).fill(0) : null), failedTasks: saturation?.failedTasks ?? 0 }
}

export type WorkspacePeople = { members: MemberEntry[]; invites: InviteEntry[]; roles: WorkspaceRoleEntry[] }

// Each person by the id of their role; a row the database has not given one yet by its legacy role.
export function consoleMembersOf({ members, invites, roles }: WorkspacePeople, selfId: string): { members: ConsolePerson<string>[]; invitations: ConsoleInvitation[]; roles: WorkspaceRoleEntry[] } {
    const roleOf = ({ role, roleId }: { role: MemberEntry['role']; roleId: string | null }) => roleId ?? roles.find(candidate => (role === 'admin' ? candidate.kind === 'admin' : candidate.defaultKey === 'member'))?.id ?? role
    return {
        members: members.map(member => ({ userId: member.userId, name: member.name, email: member.email, photo: null, role: roleOf(member), isSelf: member.userId === selfId })),
        invitations: invites.map(invite => ({ id: invite.id, email: invite.email, role: roleOf(invite) })),
        roles,
    }
}

export type Team = Pick<OrganizationTeam, 'members' | 'invitations'>

export function consoleTeamOf({ members, invitations }: Team, selfId: string): { people: ConsolePerson<OrganizationRole>[]; invitations: ConsoleInvitation[] } {
    return {
        people: members.map(({ userId, name, email, avatarUrl, role }) => ({ userId, name, email, photo: avatarUrl, role, isSelf: userId === selfId })),
        invitations: invitations.map(({ id, email, role }) => ({ id, email, role })),
    }
}

// The pages already shown stay under a fresh first one, unless so much happened since that the two no
// longer touch.
export function mergeCreditHistory(fresh: OrganizationCredit, known: OrganizationCredit): OrganizationCredit {
    const oldestFresh = fresh.movements.at(-1)
    const older = oldestFresh ? known.movements.filter(movement => movement.seq < oldestFresh.seq) : []
    const touches = !!oldestFresh && known.movements.some(movement => movement.seq >= oldestFresh.seq - 1)
    if (!touches || older.length === 0) return fresh
    return { ...fresh, movements: [...fresh.movements, ...older], nextBeforeSeq: known.nextBeforeSeq }
}

export function consoleDomainOf({ problem, ...domain }: OrganizationDomain, words: (problem: DomainProblem) => string): ConsoleDomain {
    return { ...domain, error: problem && words(problem) }
}

export function consoleEmailOf<T extends { domain: OrganizationEmailDomain | null }>({ domain, ...email }: T, words: (problem: EmailDomainProblem) => string): Omit<T, 'domain'> & { domain: ConsoleEmailDomain | null } {
    if (!domain) return { ...email, domain: null }
    const { problem, ...rest } = domain
    return { ...email, domain: { ...rest, error: problem && words(problem) } }
}
