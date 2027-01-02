import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { loadLifecycleContext } from './discovery'
import { findTrustpilotBacklog, isUsageDropScan } from './discovery-customers'

vi.mock('@/lib/templates/recommend', () => ({ loadRecommendCandidates: vi.fn().mockResolvedValue([]), recommendContext: vi.fn(), shortlistTemplates: vi.fn().mockReturnValue([]) }))

const NOW = new Date('2026-09-20T12:00:00.000Z')
const HOUR = 60 * 60_000
const DAY = 24 * HOUR

const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs).toISOString()

type Row = Record<string, unknown>
type Tables = Partial<Record<'users' | 'workspaces' | 'workspace_onboarding' | 'workspace_members' | 'agents' | 'notifications' | 'lifecycle_emails' | 'workspace_archives' | 'user_presence' | 'user_active_days' | 'app_build_days' | 'organization_checkout_starts' | 'invitation_redemptions', Row[]>>

function compare(value: unknown, bound: unknown, test: (a: string | number, b: string | number) => boolean) {
    return value !== null && value !== undefined && test(value as string | number, bound as string | number)
}

// A tiny PostgREST: applies the filters the helpers emit to an in-memory table, so the bounds that
// the module applies itself in TypeScript are exercised against rows the query really returned.
function matches(row: Row, calls: readonly SupabaseCall[]): boolean {
    return calls.every(({ method, args: [column, value] }) => {
        const cell = row[column as string]
        switch (method) {
            case 'eq':
                return cell === value
            case 'in':
                return (value as unknown[]).includes(cell)
            case 'gte':
                return compare(cell, value, (a, b) => a >= b)
            case 'lte':
                return compare(cell, value, (a, b) => a <= b)
            case 'is':
                return cell === null || cell === undefined
            case 'not':
                return cell !== null && cell !== undefined
            default:
                return true
        }
    })
}

// PostgREST's `max_rows`: whatever `limit` or `range` asks, one response holds at most this many rows.
const MAX_ROWS = 1000

function ordered(rows: Row[], calls: readonly SupabaseCall[]): Row[] {
    const order = calls.find(call => call.method === 'order')
    if (!order) return rows
    const [column, options] = order.args as [string, { ascending?: boolean } | undefined]
    const direction = options?.ascending === false ? -1 : 1
    return [...rows].sort((a, b) => (String(a[column]) < String(b[column]) ? -direction : String(a[column]) > String(b[column]) ? direction : 0))
}

function page(rows: Row[], calls: readonly SupabaseCall[]): Row[] {
    const range = calls.find(call => call.method === 'range')
    const limit = calls.find(call => call.method === 'limit')
    const [from, to] = range ? (range.args as [number, number]) : [0, limit ? (limit.args[0] as number) - 1 : Infinity]
    return rows.slice(from, Math.min(to + 1, from + MAX_ROWS))
}

// What production answers past ~400 UUIDs in one `in` list: PostgREST echoes the URL in a response
// header, and Node's fetch refuses a response whose headers pass 16 KiB.
const HEADERS_OVERFLOW = { message: 'TypeError: fetch failed', details: 'Headers Overflow Error' }

function longestInList(calls: readonly SupabaseCall[]): number {
    return Math.max(0, ...calls.filter(call => call.method === 'in').map(call => (call.args[1] as unknown[]).length))
}


function database(tables: Tables, { maxInValues = Infinity, fails = () => false }: { maxInValues?: number; fails?: (table: string, calls: readonly SupabaseCall[]) => boolean } = {}) {
    return fakeSupabase((table, calls) => {
        if (longestInList(calls) > maxInValues || fails(table, calls)) return { data: null, error: HEADERS_OVERFLOW }
        const rows = (tables[table as keyof Tables] ?? []).filter(row => matches(row, calls))
        return { data: page(ordered(rows, calls), calls), count: rows.length }
    })
}

// Paid long enough ago to fall in none of the windows the plan emails read (a quarter of a plan, its
// first weeks): a test about one of them sets its own date.
function workspace(id: number, overrides: Row = {}): Row {
    return { id, name: `ws ${id}`, trial_ends_at: null, subscription_status: 'active', subscription_cancel_at: null, first_paid_at: '2026-02-15T00:00:00.000Z', stripe_customer_id: null, onboarded_at: '2026-02-01T00:00:00.000Z', ...overrides }
}

const RUNNING_TRIAL: Row = { subscription_status: 'trialing', first_paid_at: null, trial_started_at: at(-2 * DAY), trial_ends_at: at(3 * DAY) }

function user(id: string, workspaceId: number, overrides: Row = {}): Row {
    return { id, workspace_id: workspaceId, signed_up_at: '2026-02-01T00:00:00.000Z', email_notification_prefs: null, ...overrides }
}

function member(workspaceId: number, userId: string, createdAt: string): Row {
    return { workspace_id: workspaceId, user_id: userId, created_at: createdAt, organization_staff: false }
}

describe('loadLifecycleContext', () => {
    beforeEach(() => vi.stubEnv('LIFECYCLE_EMAILS_START_AT', '2026-01-01T00:00:00.000Z'))
    afterEach(() => vi.unstubAllEnvs())

    it('returns nothing and reads no user when there is no candidate', async () => {
        const db = database({})

        const context = await loadLifecycleContext(db.client, NOW)

        expect(context.snapshots).toEqual([])
        expect(db.chainsOn('workspace_members')).toEqual([])
    })

    it('reaches a candidate workspace through its founder only', async () => {
        const db = database({
            workspaces: [workspace(1, { trial_ends_at: at(12 * HOUR), subscription_status: 'trialing', first_paid_at: null })],
            workspace_members: [member(1, 'founder', '2026-02-01T00:00:00.000Z'), member(1, 'colleague', '2026-03-01T00:00:00.000Z')],
            users: [user('founder', 1), user('colleague', 1)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots).toHaveLength(1)
        expect(snapshots[0]).toMatchObject({ userId: 'founder', isFounder: true, memberCount: 2 })
    })

    it('reads when each person was last seen, on the web or on a phone, and when the trial started', async () => {
        const db = database({
            workspaces: [workspace(1, { trial_started_at: at(-4 * DAY), trial_ends_at: at(12 * HOUR), subscription_status: 'trialing', first_paid_at: null })],
            workspace_members: [member(1, 'founder', '2026-02-01T00:00:00.000Z')],
            users: [user('founder', 1)],
            user_presence: [{ user_id: 'founder', last_seen_at: at(-10 * DAY) }],
            app_build_days: [
                { user_id: 'founder', day: at(-3 * DAY).slice(0, 10) },
                { user_id: 'founder', day: at(-5 * DAY).slice(0, 10) },
            ],
        })

        const [snapshot] = (await loadLifecycleContext(db.client, NOW)).snapshots

        expect(snapshot.lastActiveAt).toEqual(new Date(at(-3 * DAY).slice(0, 10)))
        expect(snapshot.trialStartedAt).toEqual(new Date(at(-4 * DAY)))
    })

    it('counts a day the web app was open as a sign of life: a closed tab leaves no presence behind', async () => {
        const db = database({
            workspaces: [workspace(1, { trial_started_at: at(-4 * DAY), trial_ends_at: at(12 * HOUR), subscription_status: 'trialing', first_paid_at: null })],
            workspace_members: [member(1, 'founder', '2026-02-01T00:00:00.000Z')],
            users: [user('founder', 1)],
            user_active_days: [{ user_id: 'founder', workspace_id: 1, day: at(-DAY).slice(0, 10) }],
        })

        const [snapshot] = (await loadLifecycleContext(db.client, NOW)).snapshots

        expect(snapshot.lastActiveAt).toEqual(new Date(at(-DAY).slice(0, 10)))
    })

    it('writes to nobody of a workspace an organization runs, whatever it would have been about', async () => {
        const tables = (organization_id: string | null) => ({
            workspaces: [
                workspace(1, { trial_ends_at: at(12 * HOUR), subscription_status: 'trialing', first_paid_at: null, organization_id }),
                workspace(2, { trial_ends_at: at(-12 * HOUR), subscription_status: 'canceled', first_paid_at: null, organization_id }),
                workspace(3, { subscription_cancel_at: at(3 * DAY), organization_id }),
                workspace(4, { onboarded_at: at(-2 * DAY), organization_id }),
                workspace(5, { subscription_status: 'canceled', boxes_archived_at: at(-86 * DAY), organization_id }),
                workspace(6, { renewal_reminder_at: at(-HOUR), renewal_reminder_user_id: 'user-6', organization_id }),
                workspace(7, { onboarded_at: null, organization_id }),
            ],
            workspace_archives: [{ workspace_id: 5, archived_at: at(-86 * DAY), expires_at: at(4 * DAY) }],
            workspace_members: [1, 2, 3, 4, 5, 6, 7].map(id => member(id, `user-${id}`, '2026-02-01T00:00:00.000Z')),
            users: [1, 2, 3, 4, 5, 6, 7].map(id => user(`user-${id}`, id, id === 7 ? { signed_up_at: at(-30 * HOUR) } : {})),
        })

        const own = await loadLifecycleContext(database(tables(null)).client, NOW)
        expect(own.snapshots.map(snapshot => snapshot.workspaceId).sort()).toEqual([1, 2, 3, 4, 5, 6, 7])

        const managed = await loadLifecycleContext(database(tables('org-nordlys')).client, NOW)
        expect(managed.snapshots).toEqual([])
        expect(managed.users.size).toBe(0)
    })

    it('counts one member when the membership rows are missing', async () => {
        const db = database({
            users: [user('fresh', 5, { signed_up_at: at(-30 * HOUR) })],
            workspaces: [workspace(5)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots[0]).toMatchObject({ userId: 'fresh', memberCount: 1, isFounder: false })
    })

    it('applies the subscription horizon itself', async () => {
        const db = database({
            workspaces: [workspace(10, { subscription_cancel_at: at(3 * DAY) }), workspace(11, { subscription_cancel_at: at(20 * DAY) })],
            workspace_members: [member(10, 'soon', '2026-02-01T00:00:00.000Z'), member(11, 'later', '2026-02-01T00:00:00.000Z')],
            users: [user('soon', 10), user('later', 11)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots.map(snapshot => snapshot.userId)).toEqual(['soon'])
    })

    it('counts down to nothing on a lifetime plan that kept the end date of its cancelled trial', async () => {
        const db = database({
            workspaces: [workspace(20, { plan: 'lifetime', subscription_cancel_at: at(3 * DAY) }), workspace(21, { plan: 'base', subscription_cancel_at: at(3 * DAY) })],
            workspace_members: [member(20, 'lifetime', '2026-02-01T00:00:00.000Z'), member(21, 'base', '2026-02-01T00:00:00.000Z')],
            users: [user('lifetime', 20), user('base', 21)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(Object.fromEntries(snapshots.map(snapshot => [snapshot.userId, snapshot.subscriptionCancelAt]))).toEqual({ lifetime: null, base: new Date(at(3 * DAY)) })
    })

    it('brings in a workspace whose pause ends within three days, with the dates of its pause', async () => {
        const db = database({
            workspaces: [
                workspace(1, { pause_starts_at: at(-28 * DAY), pause_ends_at: at(2 * DAY) }),
                workspace(2, { pause_starts_at: at(-10 * DAY), pause_ends_at: at(20 * DAY) }),
            ],
            workspace_members: [member(1, 'one', '2026-02-01T00:00:00.000Z'), member(2, 'two', '2026-02-01T00:00:00.000Z')],
            users: [user('one', 1), user('two', 2)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots.map(snapshot => snapshot.userId)).toEqual(['one'])
        expect(snapshots[0]).toMatchObject({ pauseStartsAt: new Date(at(-28 * DAY)), pauseEndsAt: new Date(at(2 * DAY)) })
    })

    it('reads every subscriber of a month or more on the one sweep a day that looks for a drop in use', async () => {
        const tables = {
            workspaces: [workspace(1), workspace(2, { first_paid_at: at(-10 * DAY) }), workspace(3, { subscription_status: 'canceled' })],
            workspace_members: [member(1, 'one', '2026-02-01T00:00:00.000Z'), member(2, 'two', '2026-02-01T00:00:00.000Z'), member(3, 'three', '2026-02-01T00:00:00.000Z')],
            users: [user('one', 1), user('two', 2), user('three', 3)],
        }

        expect((await loadLifecycleContext(database(tables).client, NOW)).snapshots).toEqual([])
        const { snapshots } = await loadLifecycleContext(database(tables).client, new Date('2026-09-20T09:05:00.000Z'))
        expect(snapshots.map(snapshot => snapshot.userId)).toEqual(['one'])
    })

    it('reaches whoever asked for a due renewal reminder, and only them', async () => {
        const db = database({
            workspaces: [
                workspace(30, { renewal_reminder_at: at(-HOUR), renewal_reminder_user_id: 'asker' }),
                workspace(31, { renewal_reminder_at: at(2 * DAY), renewal_reminder_user_id: 'early' }),
            ],
            workspace_members: [member(30, 'founder', '2026-02-01T00:00:00.000Z'), member(30, 'asker', '2026-03-01T00:00:00.000Z'), member(31, 'early', '2026-02-01T00:00:00.000Z')],
            users: [user('founder', 30), user('asker', 30), user('early', 31)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots.map(snapshot => snapshot.userId)).toEqual(['asker'])
        expect(snapshots[0]).toMatchObject({ isFounder: false, renewalReminderAt: new Date(at(-HOUR)) })
    })

    it('keeps a trial ending within a day or ended within the window, and drops the rest', async () => {
        const trial = (id: number, endsAt: string) => workspace(id, { trial_ends_at: endsAt, subscription_status: 'trialing', first_paid_at: null })
        const db = database({
            workspaces: [trial(20, at(-HOUR)), trial(21, at(-10 * DAY)), trial(22, at(12 * HOUR)), trial(23, at(3 * DAY))],
            workspace_members: [20, 21, 22, 23].map(id => member(id, `u${id}`, '2026-02-01T00:00:00.000Z')),
            users: [20, 21, 22, 23].map(id => user(`u${id}`, id)),
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots.map(snapshot => snapshot.workspaceId).sort()).toEqual([20, 22])
    })

    it('brings in a paused workspace with an archive expiring this week, carrying its current archive', async () => {
        const archive = (workspaceId: number, archivedAt: string, expiresAt: string) => ({ workspace_id: workspaceId, archived_at: archivedAt, expires_at: expiresAt })
        const lapsed = (id: number) => workspace(id, { subscription_status: 'canceled', boxes_archived_at: at(-85 * DAY) })
        const db = database({
            workspaces: [lapsed(30), lapsed(31), lapsed(32)],
            workspace_archives: [
                archive(30, at(-85 * DAY), at(5 * DAY)),
                // Paused, restored, paused again: the older archive is expiring, the current one is not.
                archive(31, at(-85 * DAY), at(5 * DAY)),
                archive(31, at(-10 * DAY), at(80 * DAY)),
                archive(32, at(-60 * DAY), at(30 * DAY)),
            ],
            workspace_members: [30, 31, 32].map(id => member(id, `u${id}`, '2026-02-01T00:00:00.000Z')),
            users: [30, 31, 32].map(id => user(`u${id}`, id)),
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots.map(snapshot => snapshot.workspaceId).sort()).toEqual([30, 31])
        expect(snapshots.find(snapshot => snapshot.workspaceId === 30)).toMatchObject({ boxesArchivedAt: new Date(at(-85 * DAY)), pausedArchive: { archivedAt: new Date(at(-85 * DAY)), expiresAt: new Date(at(5 * DAY)) } })
        expect(snapshots.find(snapshot => snapshot.workspaceId === 31)?.pausedArchive).toEqual({ archivedAt: new Date(at(-10 * DAY)), expiresAt: new Date(at(80 * DAY)) })
    })

    it('reaches whoever opened the payment of a new organization in the last two days, with what they chose, as active then', async () => {
        const db = database({
            workspaces: [workspace(1), workspace(2)],
            users: [user('agency', 1), user('earlier', 2)],
            organization_checkout_starts: [
                { user_id: 'agency', name: 'Studio Nova', workspaces: 10, started_at: at(-2 * HOUR) },
                { user_id: 'earlier', name: 'Old Studio', workspaces: 5, started_at: at(-3 * DAY) },
            ],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots).toHaveLength(1)
        // Signed up in February and never seen in the app since: the payment is what makes them active.
        expect(snapshots[0]).toMatchObject({ userId: 'agency', lastActiveAt: new Date(at(-2 * HOUR)), organizationCheckout: { startedAt: new Date(at(-2 * HOUR)), name: 'Studio Nova', workspaces: 10 } })
    })

    it('finds every lifetime deal two weeks in, past two hundred of them in the week', async () => {
        const ids = Array.from({ length: 250 }, (_, index) => index + 1)
        const db = database({
            workspaces: [...ids, 900, 901].map(id => workspace(id, { plan: 'lifetime', first_paid_at: null })),
            users: [...ids, 900, 901].map(id => user(`u${id}`, id)),
            workspace_members: [...ids, 900, 901].map(id => member(id, `u${id}`, '2026-02-01T00:00:00.000Z')),
            invitation_redemptions: [
                ...ids.map(id => ({ workspace_id: id, redeemed_at: at(-20 * DAY + id * 30 * 60_000) })),
                { workspace_id: 900, redeemed_at: at(-13 * DAY) },
                { workspace_id: 901, redeemed_at: at(-22 * DAY) },
            ],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots.map(snapshot => snapshot.workspaceId).sort((a, b) => a - b)).toEqual(ids)
    })

    it('brings in the founders of the workspaces a catch-up adds', async () => {
        const tables = { workspaces: [workspace(1), workspace(2)], users: [user('a', 1), user('b', 2)], workspace_members: [member(1, 'a', at(-60 * DAY)), member(2, 'b', at(-60 * DAY))] }

        expect((await loadLifecycleContext(database(tables).client, NOW)).snapshots).toEqual([])
        expect((await loadLifecycleContext(database(tables).client, NOW, undefined, new Set([2]))).snapshots.map(snapshot => snapshot.userId)).toEqual(['b'])
    })

    it('narrows the sweep to the users asked for', async () => {
        const db = database({
            users: [user('a', 1, { signed_up_at: at(-30 * HOUR) }), user('b', 2, { signed_up_at: at(-30 * HOUR) })],
            workspaces: [workspace(1), workspace(2)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW, ['b'])

        expect(snapshots.map(snapshot => snapshot.userId)).toEqual(['b'])
    })

    it('lists as idle only the young agents that never completed a run', async () => {
        const db = database({
            agents: [
                { id: 'idle', workspace_id: 1, kind: 'coworker', name: 'Idle', created_at: at(-30 * HOUR), disabled_at: null },
                { id: 'cos', workspace_id: 1, kind: 'foreman', name: 'Chief of Staff', created_at: at(-30 * HOUR), disabled_at: null },
                { id: 'busy', workspace_id: 1, kind: 'coworker', name: 'Busy', created_at: at(-30 * HOUR), disabled_at: null },
            ],
            notifications: [{ agent_id: 'busy', workspace_id: 1, event: 'agent.schedule.completed', kind: 'done', source: 'schedule', created_at: at(-HOUR) }],
            workspace_members: [member(1, 'owner', '2026-02-01T00:00:00.000Z')],
            users: [user('owner', 1)],
            workspaces: [workspace(1)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots[0].idleAgents.map(agent => agent.id)).toEqual(['idle'])
        expect(snapshots[0].agentCount).toBe(2)
        expect(snapshots[0].successfulRuns).toBe(1)
    })

    it('reads the onboarding of the workspace, so a member invited into a running one owes none', async () => {
        const db = database({
            users: [user('invited', 7, { signed_up_at: at(-30 * HOUR) })],
            workspaces: [workspace(7, { onboarded_at: '2026-03-01T00:00:00.000Z' })],
            workspace_members: [member(7, 'founder', '2026-02-01T00:00:00.000Z'), member(7, 'invited', at(-30 * HOUR))],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW, ['invited'])

        expect(snapshots[0]).toMatchObject({ userId: 'invited', isFounder: false, onboardingCompletedAt: new Date('2026-03-01T00:00:00.000Z') })
    })

    it('reaches the founder of a freshly onboarded workspace, with its answers', async () => {
        const answers = { company_name: 'Acme', industry: 'sales' }
        const db = database({
            workspaces: [workspace(8, { onboarded_at: at(-30 * HOUR) })],
            workspace_onboarding: [{ workspace_id: 8, answers }],
            workspace_members: [member(8, 'founder', '2026-02-01T00:00:00.000Z')],
            users: [user('founder', 8)],
        })

        const context = await loadLifecycleContext(db.client, NOW)

        expect(context.snapshots).toHaveLength(1)
        expect(context.snapshots[0]).toMatchObject({ userId: 'founder', isFounder: true, onboardingCompletedAt: new Date(at(-30 * HOUR)) })
        expect(context.workspaces.get(8)?.onboarding_answers).toEqual(answers)
    })

    it('leaves out a user whose workspace row is missing', async () => {
        const db = database({ users: [user('orphan', 404, { signed_up_at: at(-30 * HOUR) })] })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots).toEqual([])
    })

    it('does not call idle a young agent whose only run lies past the first thousand rows read', async () => {
        const run = (id: string, agentId: string) => ({ id, agent_id: agentId, workspace_id: 1, event: 'agent.message.completed', kind: 'done', source: null, created_at: at(-2 * DAY) })
        const db = database({
            agents: [
                { id: 'busy', workspace_id: 1, kind: 'coworker', name: 'Busy', created_at: at(-30 * HOUR), disabled_at: null },
                { id: 'late', workspace_id: 1, kind: 'coworker', name: 'Late', created_at: at(-30 * HOUR), disabled_at: null },
            ],
            notifications: [...Array.from({ length: 1200 }, (_, i) => run(`n-${String(i).padStart(4, '0')}`, 'busy')), run('n-9999', 'late')],
            workspace_members: [member(1, 'owner', '2026-02-01T00:00:00.000Z')],
            users: [user('owner', 1)],
            // A running trial is what brings the workspace in, now that its coworkers are not idle.
            workspaces: [workspace(1, RUNNING_TRIAL)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots[0].idleAgents).toEqual([])
    })

    it('counts every agent and member of a workspace past the first thousand rows', async () => {
        const db = database({
            workspaces: [workspace(1, { trial_ends_at: at(12 * HOUR), subscription_status: 'trialing', first_paid_at: null })],
            agents: Array.from({ length: 1500 }, (_, i) => ({ id: `agent-${String(i).padStart(4, '0')}`, workspace_id: 1, kind: 'coworker', name: `Agent ${i}`, created_at: '2026-02-01T00:00:00.000Z', disabled_at: null })),
            workspace_members: [member(1, 'founder', '2026-02-01T00:00:00.000Z'), ...Array.from({ length: 1100 }, (_, i) => member(1, `member-${i}`, `2026-03-01T00:00:00.${String(i).padStart(3, '0')}Z`))],
            users: [user('founder', 1)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots[0]).toMatchObject({ userId: 'founder', isFounder: true, agentCount: 1500, memberCount: 1101 })
    })

    it('scans the run log up to its own limit, past the thousand rows one response holds', async () => {
        const run = (id: number, workspaceId: number, createdAt: string) => ({ id: `n-${id}`, agent_id: `agent-${workspaceId}`, workspace_id: workspaceId, event: 'agent.message.completed', kind: 'done', source: 'schedule', created_at: createdAt })
        const busy = Array.from({ length: 1200 }, (_, i) => run(i, 1, at(-HOUR - i * 1000)))
        const db = database({
            notifications: [...busy, run(9999, 2, at(-3 * DAY))],
            workspaces: [workspace(1, RUNNING_TRIAL), workspace(2, RUNNING_TRIAL)],
            workspace_members: [member(1, 'busy-owner', '2026-02-01T00:00:00.000Z'), member(2, 'quiet-owner', '2026-02-01T00:00:00.000Z')],
            users: [user('busy-owner', 1), user('quiet-owner', 2)],
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots.find(snapshot => snapshot.userId === 'busy-owner')?.successfulRuns).toBe(1200)
        expect(snapshots.find(snapshot => snapshot.userId === 'quiet-owner')?.successfulRuns).toBe(1)
    })

    it('reaches every candidate when there are more than one request can list', async () => {
        const trial = (id: number, endsAt: string) => workspace(id, { trial_ends_at: endsAt, subscription_status: 'trialing', first_paid_at: null })
        const ids = Array.from({ length: 300 }, (_, i) => 1000 + i)
        const db = database(
            {
                workspaces: ids.map((id, i) => trial(id, at(i % 2 === 0 ? 12 * HOUR : -HOUR))),
                workspace_members: ids.map(id => member(id, `founder-${id}`, '2026-02-01T00:00:00.000Z')),
                users: ids.map(id => user(`founder-${id}`, id)),
            },
            { maxInValues: 100 },
        )

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots).toHaveLength(300)
        expect(Math.max(...db.chains.map(longestInList))).toBeLessThanOrEqual(100)
    })

    it('reads every recent signup, the newest among them, past what one page holds', async () => {
        const ids = Array.from({ length: 1200 }, (_, i) => 5000 + i)
        const db = database({
            // Signed up one after the other over the last two days: the newest stopped on the card screen minutes ago.
            users: ids.map((id, i) => user(`signup-${id}`, id, { signed_up_at: at(-2 * DAY + i * 2 * 60_000) })),
            workspaces: ids.map(id => workspace(id)),
        })

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots).toHaveLength(1200)
        expect(snapshots.some(snapshot => snapshot.userId === 'signup-6199')).toBe(true)
    })

    it('fails the sweep when a read fails, rather than finding nobody', async () => {
        const db = fakeSupabase((table, calls) => {
            if (table === 'users' && calls.some(call => call.method === 'in')) return { data: null, error: HEADERS_OVERFLOW }
            if (table === 'workspaces') return { data: [workspace(1, { trial_ends_at: at(12 * HOUR), subscription_status: 'trialing', first_paid_at: null })] }
            if (table === 'workspace_members') return { data: [member(1, 'founder', '2026-02-01T00:00:00.000Z')] }
            return { data: [] }
        })

        await expect(loadLifecycleContext(db.client, NOW)).rejects.toThrow(/users/)
    })

    it('reads the runs of more idle agents than one request can list', async () => {
        const agents = Array.from({ length: 150 }, (_, i) => ({ id: `agent-${String(i).padStart(3, '0')}`, workspace_id: 1, kind: 'coworker', name: `Agent ${i}`, created_at: at(-30 * HOUR), disabled_at: null }))
        const db = database(
            {
                agents,
                notifications: [{ id: 'n-1', agent_id: 'agent-149', workspace_id: 1, event: 'agent.schedule.completed', kind: 'done', source: 'schedule', created_at: at(-HOUR) }],
                workspace_members: [member(1, 'owner', '2026-02-01T00:00:00.000Z')],
                users: [user('owner', 1)],
                workspaces: [workspace(1)],
            },
            { maxInValues: 100 },
        )

        const { snapshots } = await loadLifecycleContext(db.client, NOW)

        expect(snapshots[0].idleAgents).toHaveLength(149)
        expect(snapshots[0].idleAgents.map(agent => agent.id)).not.toContain('agent-149')
        expect(Math.max(...db.chains.map(longestInList))).toBeLessThanOrEqual(100)
    })
})

describe('isUsageDropScan', () => {
    it('holds on the sweep that starts in the first quarter of 9:00 UTC only', () => {
        expect(isUsageDropScan(new Date('2026-09-20T09:00:00.000Z'))).toBe(true)
        expect(isUsageDropScan(new Date('2026-09-20T09:14:59.000Z'))).toBe(true)
        expect(isUsageDropScan(new Date('2026-09-20T09:15:00.000Z'))).toBe(false)
        expect(isUsageDropScan(new Date('2026-09-20T21:05:00.000Z'))).toBe(false)
    })
})

describe('findTrustpilotBacklog', () => {
    it('lists the paying customers past the three weeks the invitation runs for, organizations left out', async () => {
        const db = database({
            workspaces: [
                workspace(1, { plan: 'pro', first_paid_at: at(-22 * DAY) }),
                workspace(2, { plan: 'pro', first_paid_at: at(-20 * DAY) }),
                workspace(3, { plan: 'lifetime', first_paid_at: null }),
                // Paid a plan long ago, then redeemed a code: the redeem counts.
                workspace(4, { plan: 'lifetime_restricted', first_paid_at: at(-90 * DAY) }),
                workspace(5, { plan: 'pro', first_paid_at: at(-60 * DAY), subscription_status: 'canceled' }),
                workspace(6, { plan: 'pro', first_paid_at: at(-60 * DAY), organization_id: 'org-nordlys' }),
                workspace(7, { plan: 'pro', first_paid_at: null }),
            ],
            invitation_redemptions: [{ workspace_id: 3, redeemed_at: at(-45 * DAY) }, { workspace_id: 4, redeemed_at: at(-15 * DAY) }],
        })

        expect([...(await findTrustpilotBacklog(db.client, NOW))]).toEqual([1, 3])
    })
})
