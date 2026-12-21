import 'server-only'

import { actorFromContext, visibleAgentIds } from '@/app/api/_auth/access'
import { contextPermissions, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { readWorkspaceEngineRewind, type WorkspaceRewindRead } from '@/app/api/_services/engine-rewind.service'
import { graphWindow, streaks, type AccountYear, type AccountYearView } from '@/lib/account/year'
import { keptReads } from '@/lib/cache/kept-reads'
import { localHours } from '@/lib/rewind/build'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany } from '@/supabase/supabase-helpers'
import { referralViewFor } from '@rerun/cloud/billing.server'
import { validTimeZone } from '@rerun/contracts'

const HOUR_MS = 3_600_000
const CREW_SIZE = 4
const CREW_AGENT_COLUMNS = ['id', 'name', 'kind', 'engine_agent_id'] as const
// A year moves little within an hour, and the machine takes a while to add up its weeks: Profile opens
// on one read per workspace and day of the graph, and a failed one is tried again sooner.
const ENGINE_TTL_MS = HOUR_MS
const ENGINE_FAILED_TTL_MS = 5 * 60_000
const ENGINE_KEPT_MAX = 500

const engineWeeks = keptReads<WorkspaceRewindRead>({ ttlMs: ENGINE_TTL_MS, failedTtlMs: ENGINE_FAILED_TTL_MS, max: ENGINE_KEPT_MAX })

// The person's last 53 weeks on the workspace: the runs of its coworkers day by day (the engine's
// hours, in the workspace's zone), the days they had the app open, and the coworkers they see who
// did the most. Null when the machine cannot count its runs.
async function readAccountYear(ctx: WorkspaceContext, now: Date): Promise<AccountYear | null> {
    const timezone = validTimeZone(ctx.workspace.timezone) ?? 'UTC'
    const { dates, from } = graphWindow(timezone, now)
    const { rewind: engine } = await engineWeeks(`${ctx.workspace.id}:${from}`, () => readWorkspaceEngineRewind(ctx.workspace.id, { from, to: now.toISOString() }, 'account-year'))
    if (!engine) return null

    const supabase = createServiceRoleClient()
    const [present, agents, visible] = await Promise.all([
        selectMany(supabase, 'user_active_days', ['day'] as const, { user_id: ctx.userId, workspace_id: ctx.workspace.id, day: { gte: dates[0] } }),
        selectAll(supabase, 'agents', CREW_AGENT_COLUMNS, { workspace_id: ctx.workspace.id }),
        visibleAgentIds(actorFromContext(ctx)),
    ])
    if (present.error) throw new Error(`the active days could not be read: ${present.error.message}`)
    if (agents.error) throw new Error(`the coworkers could not be read: ${agents.error.message}`)

    const runsByDay = localHours(engine.hours, timezone).days
    const here = new Set((present.data ?? []).map(row => row.day))
    const days = dates.map(date => ({ date, runs: runsByDay.get(date) ?? 0, here: here.has(date) }))
    const { current, longest } = streaks(days)

    const byEngineId = new Map((agents.data ?? []).flatMap(agent => (agent.engine_agent_id ? [[agent.engine_agent_id, agent] as const] : [])))
    const crew = engine.coworkers
        .flatMap(coworker => {
            const agent = byEngineId.get(coworker.agentId)
            if (!agent || agent.kind !== 'coworker' || (visible !== 'all' && !visible.has(agent.id))) return []
            return [{ id: agent.id, name: agent.name, runs: coworker.runs }]
        })
        .sort((a, b) => b.runs - a.runs)
        .slice(0, CREW_SIZE)

    return {
        days,
        runs: days.reduce((sum, day) => sum + day.runs, 0),
        hoursWorked: Math.round(engine.coworkers.reduce((sum, coworker) => sum + coworker.workMs, 0) / HOUR_MS),
        activeDays: here.size,
        currentStreak: current,
        longestStreak: longest,
        crew,
    }
}

// The referral link rides on every share of the card, for a member who may see the billing, as the
// Refer a friend pane of the plan dialog.
export async function readAccountYearView(ctx: WorkspaceContext, now: Date = new Date()): Promise<AccountYearView> {
    const canRefer = contextPermissions(ctx).has('workspace.billing')
    const [year, referral] = await Promise.all([readAccountYear(ctx, now), canRefer ? referralViewFor(ctx.workspace, ctx.authUser) : null])
    return { year, referral }
}
