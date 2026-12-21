import 'server-only'

import { actorFromContext, visibleAgentIds } from '@/app/api/_auth/access'
import { contextPermissions, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { readWorkspaceEngineRewind, type WorkspaceRewindRead } from '@/app/api/_services/engine-rewind.service'
import { resolveWorkspaceIdentities } from '@/app/api/_services/members.service'
import { workspaceAppUrl } from '@/lib/brand/workspace'
import { graphWindow, streaks, type AccountYear, type AccountYearView } from '@/lib/account/year'
import { referralCardSignature } from '@/lib/account/year-card'
import { keptReads } from '@/lib/cache/kept-reads'
import { localHours } from '@/lib/rewind/build'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { referralViewFor } from '@rerun/cloud/billing.server'
import { validTimeZone, type EngineRewind } from '@rerun/contracts'

const HOUR_MS = 3_600_000
const CREW_SIZE = 4
const CREW_AGENT_COLUMNS = ['id', 'name', 'kind', 'engine_agent_id'] as const
// A year moves little within an hour, and the machine takes a while to add up its weeks: Profile opens
// on one read per workspace and day of the graph, and a failed one is tried again sooner.
const ENGINE_TTL_MS = HOUR_MS
const ENGINE_FAILED_TTL_MS = 5 * 60_000
const ENGINE_KEPT_MAX = 500

const engineWeeks = keptReads<WorkspaceRewindRead>({ ttlMs: ENGINE_TTL_MS, failedTtlMs: ENGINE_FAILED_TTL_MS, max: ENGINE_KEPT_MAX })

type YearOf = { workspaceId: number; timezone: string | null | undefined; userId: string }
type YearDays = Omit<AccountYear, 'crew'>

// The person's last 53 weeks on the workspace: the runs of its coworkers day by day (the engine's
// hours, in the workspace's zone) and the days they had the app open. Null when the machine cannot
// count its runs.
async function readYearDays({ workspaceId, timezone: zone, userId }: YearOf, now: Date): Promise<{ year: YearDays; coworkers: EngineRewind['coworkers'] } | null> {
    const timezone = validTimeZone(zone) ?? 'UTC'
    const { dates, from } = graphWindow(timezone, now)
    const { rewind: engine } = await engineWeeks(`${workspaceId}:${from}`, () => readWorkspaceEngineRewind(workspaceId, { from, to: now.toISOString() }, 'account-year'))
    if (!engine) return null

    const present = await selectMany(createServiceRoleClient(), 'user_active_days', ['day'] as const, { user_id: userId, workspace_id: workspaceId, day: { gte: dates[0] } })
    if (present.error) throw new Error(`the active days could not be read: ${present.error.message}`)

    const runsByDay = localHours(engine.hours, timezone).days
    const here = new Set((present.data ?? []).map(row => row.day))
    const days = dates.map(date => ({ date, runs: runsByDay.get(date) ?? 0, here: here.has(date) }))
    const { current, longest } = streaks(days)
    return {
        coworkers: engine.coworkers,
        year: {
            days,
            runs: days.reduce((sum, day) => sum + day.runs, 0),
            hoursWorked: Math.round(engine.coworkers.reduce((sum, coworker) => sum + coworker.workMs, 0) / HOUR_MS),
            activeDays: here.size,
            currentStreak: current,
            longestStreak: longest,
        },
    }
}

// The year with the coworkers the person sees who did the most.
async function readAccountYear(ctx: WorkspaceContext, now: Date): Promise<AccountYear | null> {
    const supabase = createServiceRoleClient()
    const [read, agents, visible] = await Promise.all([
        readYearDays({ workspaceId: ctx.workspace.id, timezone: ctx.workspace.timezone, userId: ctx.userId }, now),
        selectAll(supabase, 'agents', CREW_AGENT_COLUMNS, { workspace_id: ctx.workspace.id }),
        visibleAgentIds(actorFromContext(ctx)),
    ])
    if (!read) return null
    if (agents.error) throw new Error(`the coworkers could not be read: ${agents.error.message}`)

    const byEngineId = new Map((agents.data ?? []).flatMap(agent => (agent.engine_agent_id ? [[agent.engine_agent_id, agent] as const] : [])))
    const crew = read.coworkers
        .flatMap(coworker => {
            const agent = byEngineId.get(coworker.agentId)
            if (!agent || agent.kind !== 'coworker' || (visible !== 'all' && !visible.has(agent.id))) return []
            return [{ id: agent.id, name: agent.name, runs: coworker.runs }]
        })
        .sort((a, b) => b.runs - a.runs)
        .slice(0, CREW_SIZE)

    return { ...read.year, crew }
}

// The referral link rides on every share of the card, for a member who may see the billing, as the
// Refer a friend pane of the plan dialog.
export async function readAccountYearView(ctx: WorkspaceContext, now: Date = new Date()): Promise<AccountYearView> {
    const canRefer = contextPermissions(ctx).has('workspace.billing')
    const [year, referral] = await Promise.all([readAccountYear(ctx, now), canRefer ? referralViewFor(ctx.workspace, ctx.authUser) : null])
    return { year, referral, cardLink: referral && `${referral.link}?c=${referralCardSignature(referral.code.toLowerCase())}` }
}

export type YearCardRead = { person: { name: string; avatarUrl: string | null }; year: YearDays; label: number; host: string }

// The card of the year as Profile draws it, for the link preview of the person's referral link: their
// name and photo, the year day by day and its figures, nothing of the workspace. Null while the year
// has no run to show.
export async function readYearCard({ workspaceId, userId }: { workspaceId: number; userId: string }, now: Date = new Date()): Promise<YearCardRead | null> {
    const supabase = createServiceRoleClient()
    const [workspace, identities, appUrl] = await Promise.all([
        selectMaybeSingle(supabase, 'workspaces', ['timezone'] as const, { id: workspaceId }),
        resolveWorkspaceIdentities(supabase, workspaceId, [userId]),
        workspaceAppUrl(workspaceId),
    ])
    if (workspace.error) throw new Error(`the workspace could not be read: ${workspace.error.message}`)
    const identity = identities.get(userId)
    if (!workspace.data || !identity?.name) return null
    const read = await readYearDays({ workspaceId, timezone: workspace.data.timezone, userId }, now)
    if (!read || read.year.runs === 0) return null
    const timezone = validTimeZone(workspace.data.timezone) ?? 'UTC'
    const label = Number(new Intl.DateTimeFormat('en', { timeZone: timezone, year: 'numeric' }).format(now))
    return { person: { name: identity.name, avatarUrl: identity.avatarUrl }, year: read.year, label, host: new URL(appUrl).host }
}
