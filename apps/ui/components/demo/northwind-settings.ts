import { DEFAULT_ROLE_KEYS, DEFAULT_ROLE_PERMISSIONS, type MemberProfile } from '@rerun/contracts'

import { getAccountDeletionStatusAction, getSignInMethodsAction } from '@/app/api/_actions/account.actions'
import { listMemberProfilesAction, listWorkspaceMembersAction } from '@/app/api/_actions/members.actions'
import { listRolesAction } from '@/app/api/_actions/roles.actions'
import { readWorkspaceUsageAction } from '@/app/api/_actions/usage.actions'
import type { WorkspaceRoleEntry } from '@/app/api/_services/roles.service'
import type { WorkspaceUsageRun } from '@/app/api/_services/usage.service'
import { graphWindow, streaks, type AccountYearView, type ActivityDay } from '@/lib/account/year'
import { answering, type DemoBackend } from '@/lib/demo/backend'

import { AGENTS, FOREMAN_ID, FOREMAN_ROW, USER_EMAIL, USER_ID, USER_NAME, WORKSPACE } from './northwind'

const DAY_MS = 86_400_000

const ROLES: WorkspaceRoleEntry[] = [
    { id: 'role-admin', kind: 'admin', defaultKey: null, name: null, permissions: [], templateId: null },
    ...DEFAULT_ROLE_KEYS.map(key => ({ id: `role-${key}`, kind: 'default' as const, defaultKey: key, name: null, permissions: [...DEFAULT_ROLE_PERMISSIONS[key]], templateId: null })),
]

const TEAMMATES = [
    { userId: USER_ID, email: USER_EMAIL, name: USER_NAME, role: 'admin', roleId: 'role-admin' },
    { userId: '00000000-0000-4000-8000-00000000a1e2', email: 'sam@northwind.example', name: 'Sam Lee', role: 'member', roleId: 'role-manager' },
    { userId: '00000000-0000-4000-8000-00000000a1e3', email: 'priya@northwind.example', name: 'Priya Shah', role: 'member', roleId: 'role-member' },
    { userId: '00000000-0000-4000-8000-00000000a1e4', email: 'jordan@northwind.example', name: 'Jordan Kim', role: 'member', roleId: 'role-billing' },
] as const

const PROFILES: MemberProfile[] = TEAMMATES.map(teammate => ({ id: teammate.userId, name: teammate.name, avatarUrl: null, role: teammate.role }))

// A fixed pseudo-random number per key, so the same day draws the same runs on every visit.
function draw(key: string, max: number): number {
    let hash = 2166136261
    for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
    return Math.abs(hash) % (max + 1)
}

const WEEKEND = new Set([0, 6])
const COWORKERS = [{ id: FOREMAN_ID, name: FOREMAN_ROW.name, kind: FOREMAN_ROW.kind }, ...AGENTS.map(agent => ({ id: agent.id, name: agent.name, kind: agent.kind }))]

// The runs of the span the page asks for, at most its last 92 days: a few a working day per coworker,
// each started by Alex or by a routine. Refreshing (`since`) brings nothing new.
function usageRuns(from: string, to: string): WorkspaceUsageRun[] {
    const end = Math.min(Date.parse(to), Date.now())
    const start = Math.max(Date.parse(from), end - 92 * DAY_MS)
    const runs: WorkspaceUsageRun[] = []
    for (let day = Math.floor(start / DAY_MS) * DAY_MS; day <= end; day += DAY_MS) {
        const quiet = WEEKEND.has(new Date(day).getUTCDay())
        for (const coworker of COWORKERS) {
            const count = draw(`${coworker.id}:${day}`, quiet ? 1 : 4)
            for (let index = 0; index < count; index++) {
                const startedAt = day + (8 + draw(`${coworker.id}:${day}:${index}:h`, 9)) * 3_600_000 + draw(`${coworker.id}:${day}:${index}:m`, 59) * 60_000
                if (startedAt < start || startedAt > end) continue
                const inputTokens = 18_000 + draw(`${coworker.id}:${day}:${index}:in`, 60_000)
                const outputTokens = 900 + draw(`${coworker.id}:${day}:${index}:out`, 4_000)
                const byRoutine = draw(`${coworker.id}:${day}:${index}:who`, 2) === 0
                runs.push({
                    id: `run-${coworker.id.slice(-4)}-${day}-${index}`,
                    coworkerId: coworker.id,
                    status: 'done',
                    startedAt: new Date(startedAt).toISOString(),
                    finishedAt: new Date(startedAt + (40 + draw(`${coworker.id}:${day}:${index}:d`, 400)) * 1000).toISOString(),
                    provider: 'anthropic',
                    model: 'claude-sonnet-5-6',
                    inputTokens,
                    outputTokens,
                    cachedInputTokens: Math.round(inputTokens * 0.6),
                    costMicros: Math.round(inputTokens * 1.2 + outputTokens * 15),
                    starterKind: byRoutine ? 'schedule' : 'person',
                    starterId: byRoutine ? null : USER_ID,
                    starterName: byRoutine ? 'Daily routine' : USER_NAME,
                })
            }
        }
    }
    return runs
}

function accountYear(): AccountYearView {
    const { dates } = graphWindow(WORKSPACE.timezone)
    const days: ActivityDay[] = dates.map((date, index) => {
        const quiet = WEEKEND.has(new Date(`${date}T12:00:00Z`).getUTCDay())
        const recent = index > dates.length - 120
        const runs = recent ? draw(date, quiet ? 4 : 38) : draw(date, quiet ? 0 : 6)
        return { date, runs, here: runs > 0 && !quiet }
    })
    const { current, longest } = streaks(days)
    const crew = AGENTS.slice(0, 5).map((agent, index) => ({ id: agent.id, name: agent.name, runs: 420 - index * 63 }))
    const runs = days.reduce((total, day) => total + day.runs, 0)
    return { year: { days, runs, hoursWorked: Math.round(runs * 0.18), activeDays: days.filter(day => day.here).length, currentStreak: current, longestStreak: longest, crew }, referral: null, cardLink: null }
}

export const SETTINGS_ROUTES: DemoBackend['routes'] = {
    '/api/account/year': accountYear,
}

export const SETTINGS_ACTIONS: DemoBackend['actions'] = [
    answering(readWorkspaceUsageAction, query => ({ ok: true as const, usage: { runs: query.since ? [] : usageRuns(query.from, query.to), coworkers: COWORKERS, people: PROFILES.map(({ id, name, avatarUrl }) => ({ id, name, avatarUrl })), truncated: false } })),
    answering(listWorkspaceMembersAction, () => ({
        ok: true as const,
        members: TEAMMATES.map(teammate => ({ ...teammate, boxScope: 'all' as const })),
        invites: [{ id: 'invite-1', email: 'casey@northwind.example', status: 'pending', createdAt: new Date(Date.now() - 2 * DAY_MS).toISOString(), boxScope: 'all' as const, roleId: 'role-member' }],
        currentUserId: USER_ID,
        currentRole: 'admin' as const,
    })),
    answering(listRolesAction, () => ({ ok: true as const, roles: ROLES })),
    answering(listMemberProfilesAction, () => PROFILES),
    answering(getSignInMethodsAction, () => ({ ok: true as const, methods: { email: USER_EMAIL, oauth: { google: { email: USER_EMAIL, canDisconnect: true }, apple: null }, phone: null } })),
    answering(getAccountDeletionStatusAction, () => ({ ok: true as const, blockers: [] })),
]
