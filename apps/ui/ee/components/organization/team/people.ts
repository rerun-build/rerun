import { DAY_MS } from '@rerun/contracts'

import type { OrganizationTeam } from '@/ee/services/organization-team.service'

import type { ConsolePerson, OrganizationRole } from '../types'

export type Teammate = ConsolePerson<OrganizationRole> & { joinedAt: string }

export type TeamInvite = OrganizationTeam['invitations'][number]

export type Team = Pick<OrganizationTeam, 'members' | 'invitations'>

// The word on screen: the owner of the code is an Admin, its admin a Member.
export const SCREEN_ROLE = { owner: 'admin', admin: 'member' } as const satisfies Record<OrganizationRole, string>

export const teammatesOf = ({ members }: Team, selfId: string): Teammate[] => members.map(({ userId, name, email, avatarUrl, role, joinedAt }) => ({ userId, name, email, photo: avatarUrl, role, joinedAt, isSelf: userId === selfId }))

export const calledName = ({ name, email }: Pick<Teammate, 'name' | 'email'>, unknown: string): string => name ?? email ?? unknown

export const isExpired = (expiresAt: string, now = Date.now()): boolean => Date.parse(expiresAt) <= now

// Whole days left, 0 on the last one.
export const daysLeft = (expiresAt: string, now = Date.now()): number => Math.max(0, Math.floor((Date.parse(expiresAt) - now) / DAY_MS))
