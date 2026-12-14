// The WhatsApp sequence between the start and the end of a trial: one message a day at most, in
// the voice of a coworker, to bring its owner back to what their coworkers are doing. No
// 'server-only', like the rest of this folder: a Trigger.dev task runs it.
import { errorMessage } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { transformEngineMessages } from '@/lib/chat/engine-history'
import { getSessionMessages } from '@/lib/engine/client'
import { foremanUseCases, type ForemanAnswers } from '@/lib/foreman/phase'
import { loadFirstName } from '@/ee/lib/lifecycle/recipient'
import type { StoredAgentIdeas } from '@/lib/agent-ideas/stored'
import { loadTeam, type TeamMember, type TeamStatus } from '@/lib/og/team-board'
import { companyNameFromAnswers } from '@/lib/onboarding/box-name'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { formatDate } from '@rerun/i18n/format'
import { loadWhatsAppRecipient } from './recipient'
import { deliverWhatsApp, loadWhatsAppLanguage } from './send'
import { teamBoardUrl } from './team'
import { firstResultPhrase, overnightResultPhrase, pendingActionPhrase, teaserPhrase, weeklyIdeaPhrase, workActionPhrase } from './trial-phrases'
import { openTrialSlot, pickTrialMessage, type TrialAction, type TrialMessageKey, type TrialSignals } from './trial-sequence-decide'
import { firstWorkTool } from '@/lib/onboarding/work-tools'
import { isMoreTimeOffered, loadMoreTimeFacts } from '@/ee/lib/billing/more-time'
import { ACTION_LINK_PATH, ACTION_LINK_TTL_MS, createActionLinkToken } from '@/ee/lib/billing/action-link'
import {
    trialAnythingBlockingMessage,
    trialConnectAiMessage,
    trialConnectChannelsMessage,
    trialFirstJobDoneMessage,
    trialInviteTeamMessage,
    trialMoreTimeMessage,
    isTemplateApproved,
    trialIdeaForYouMessage,
    trialMorningReportMessage,
    trialNeedsYourOkMessage,
    trialNoFirstJobMessage,
    trialWeekRecapMessage,
    fallbackWords,
    templateLanguage,
    whatsappIntlLocale,
    type WhatsAppLanguage,
    type WhatsAppMessage,
} from './templates'

type Client = SupabaseClient<Database>

const RUN_LOG_LIMIT = 500
const DAY_MS = 24 * 60 * 60_000

// The emails of the trial's calendar, by the action they ask for.
const EMAILED_ACTIONS: Record<string, TrialAction> = { connect_ai: 'ai', connect_tool: 'tool', team_invite: 'team' }
const HOME_PATH = ''

const BLOCKING_STATUSES = ['awaiting_question', 'awaiting_approval', 'awaiting_connector'] as const
const WAITING_KINDS = ['question', 'approval', 'connector'] as const

const MANUAL_EVENT = 'agent.message.completed'
const SCHEDULE_EVENT = 'agent.schedule.completed'

const RUN_COLUMNS = ['id', 'agent_id', 'engine_agent_id', 'engine_session_id', 'event', 'kind', 'source', 'message', 'created_at'] as const

export type TrialSequenceReport = { considered: number; sent: Array<{ workspaceId: number; key: TrialMessageKey }>; skipped: string[] }

type TrialWorkspace = { id: number; trial_started_at: string | null; trial_ends_at: string | null; subscription_cancel_at: string | null }

type Run = { id: string; agent_id: string | null; engine_agent_id: string | null; engine_session_id: string | null; event: string; kind: string; source: string | null; message: string; created_at: string }

type Context = {
    supabase: Client
    workspaceId: number
    userId: string
    now: Date
    team: TeamMember[]
    firstName: string | null
    // The language of the one message being built, its phrases included.
    language: WhatsAppLanguage
    runs: Run[]
    waiting: Run | null
}

async function ownerOf(supabase: Client, workspaceId: number): Promise<string | null> {
    const { data } = await selectWorkspaceMembers(supabase, ['user_id'] as const, { workspace_id: workspaceId })
    return data?.[0]?.user_id ?? null
}

// The request a coworker is waiting on: the newest question, approval or connection it asked for
// on a session that is still blocked on it.
async function waitingRequest(supabase: Client, team: TeamMember[], runs: Run[]): Promise<Run | null> {
    if (!team.length) return null
    const { data: sessions } = await selectMany(supabase, 'sessions', ['engine_session_id'] as const, { agent_id: team.map(agent => agent.id), status: [...BLOCKING_STATUSES] })
    const blocked = new Set((sessions ?? []).map(session => session.engine_session_id))
    return runs.find(run => (WAITING_KINDS as readonly string[]).includes(run.kind) && run.engine_session_id && blocked.has(run.engine_session_id)) ?? null
}

async function signalsOf(supabase: Client, workspace: { id: number; startedAt: Date; cancelled: boolean }, userId: string, runs: Run[], waiting: Run | null, now: Date): Promise<TrialSignals> {
    const [{ data: phone }, { data: sent }, { data: steps }, { data: emails }] = await Promise.all([
        selectMaybeSingle(supabase, 'user_phones', ['whatsapp_replied_at'] as const, { user_id: userId }),
        selectMany(supabase, 'whatsapp_messages', ['created_at', 'template_key'] as const, { user_id: userId, created_at: { gte: workspace.startedAt.toISOString() } }, { column: 'created_at', ascending: false }),
        selectMany(supabase, 'workspace_getting_started', ['item'] as const, { workspace_id: workspace.id }),
        selectMany(supabase, 'lifecycle_emails', ['sequence_key'] as const, { workspace_id: workspace.id, sequence_key: Object.keys(EMAILED_ACTIONS), sent_at: { gte: new Date(now.getTime() - DAY_MS).toISOString() } }),
    ])
    const done = new Set((steps ?? []).map(row => row.item))
    const moreTime = await loadMoreTimeFacts(supabase, workspace.id, userId)

    return {
        cancelled: workspace.cancelled,
        repliedAt: phone?.whatsapp_replied_at ? new Date(phone.whatsapp_replied_at) : null,
        lastWhatsAppAt: sent?.[0] ? new Date(sent[0].created_at) : null,
        askedForOk: (sent ?? []).some(row => row.template_key === 'trial_needs_your_ok'),
        recapSent: (sent ?? []).some(row => row.template_key === 'trial_week_recap'),
        doneRuns: runs.filter(run => run.kind === 'done').map(run => ({ at: new Date(run.created_at), scheduled: run.event === SCHEDULE_EVENT })),
        chats: runs.filter(run => run.event === MANUAL_EVENT && run.source === null).map(run => new Date(run.created_at)),
        hasSchedule: done.has('schedule') || runs.some(run => run.event === SCHEDULE_EVENT),
        waitingOnThem: !!waiting,
        done: { ai: done.has('ai_provider'), tool: done.has('work_tool'), team: done.has('invite') },
        sent: new Set((sent ?? []).map(row => row.template_key)),
        sendable: isTemplateApproved,
        emailedRecently: new Set((emails ?? []).flatMap(row => EMAILED_ACTIONS[row.sequence_key] ?? [])),
        moreTimeOffered: !!moreTime && isMoreTimeOffered(moreTime, now),
    }
}

// What the coworker said at the end of a run, read from its engine. The 200 characters kept in the
// run log stand in when the engine cannot be reached.
async function runOutput(workspaceId: number, run: Run): Promise<string> {
    if (!run.engine_agent_id || !run.engine_session_id) return run.message
    try {
        const engine = await findWorkspaceEngine(workspaceId)
        if (!engine) return run.message
        const history = transformEngineMessages(await getSessionMessages(engine.conn, run.engine_agent_id, run.engine_session_id))
        const reply = history.findLast(message => message.role === 'assistant' && message.parts.some(part => part.type === 'text'))
        const text = reply?.parts.flatMap(part => (part.type === 'text' ? [part.text] : [])).join('\n')
        return text?.trim() || run.message
    } catch {
        return run.message
    }
}

function board(ctx: Context, status: TeamStatus): string {
    return teamBoardUrl(ctx.team, status)
}

function agentPath(agentId: string | null, tab?: string): string {
    if (!agentId) return HOME_PATH
    return tab ? `?agent=${agentId}&tab=${tab}` : `?agent=${agentId}`
}

async function ideaContext(ctx: Context): Promise<{ company: string; context: string }> {
    const { data } = await selectMaybeSingle(ctx.supabase, 'workspace_onboarding', ['answers', 'agent_ideas'] as const, { workspace_id: ctx.workspaceId })
    const answers = (data?.answers ?? {}) as ForemanAnswers
    const ideas = (data?.agent_ideas as StoredAgentIdeas | null)?.ideas ?? []
    const company = companyNameFromAnswers(answers)

    const lines = [
        `Coworker: ${ctx.team[0]?.name ?? 'an AI coworker'}`,
        company && `Company: ${company}`,
        answers.company_description && `What the company does: ${answers.company_description}`,
        ...foremanUseCases(answers.foreman ?? {}).map(useCase => `Asked to take off their hands: ${useCase}`),
        ...(answers.foreman?.needs ?? []).map(need => `Need: ${need.job}, because ${need.pain}`),
        ...ideas.slice(0, 5).map(idea => `Idea already imagined for them: ${idea.name}, ${idea.hook}`),
        ...ctx.runs.filter(run => run.kind === 'done').slice(0, 3).map(run => `A job already done: ${run.message}`),
    ]
    return { company: company ?? fallbackWords(ctx.language).yourBusiness, context: lines.filter(Boolean).join('\n') }
}

function lastChatDay(ctx: Context): string {
    const lastChat = ctx.runs.find(run => run.event === MANUAL_EVENT && run.source === null)
    return lastChat ? formatDate(lastChat.created_at, whatsappIntlLocale(ctx.language), { weekday: 'long', timeZone: 'UTC' }) : fallbackWords(ctx.language).neverChatted
}

// Null when the message has nothing true and specific enough to say.
async function messageFor(ctx: Context, key: TrialMessageKey): Promise<WhatsAppMessage | null> {
    const voice = { firstName: ctx.firstName, language: ctx.language }
    const doneRuns = ctx.runs.filter(run => run.kind === 'done')

    switch (key) {
        case 'trial_first_job_done': {
            const run = doneRuns[0]
            const result = run && (await firstResultPhrase(await runOutput(ctx.workspaceId, run), ctx.language))
            if (!run?.agent_id || !result) return null
            return trialFirstJobDoneMessage({ ...voice, imageUrl: board(ctx, { [run.agent_id]: 'working' }), result, path: agentPath(run.agent_id, 'scheduled') })
        }
        case 'trial_morning_report': {
            const run = doneRuns.find(candidate => candidate.event === SCHEDULE_EVENT)
            if (!run?.agent_id) return null
            const output = await runOutput(ctx.workspaceId, run)
            const [result, teaser] = await Promise.all([overnightResultPhrase(output, ctx.language), teaserPhrase(output, ctx.language)])
            if (!result || !teaser) return null
            return trialMorningReportMessage({ ...voice, imageUrl: board(ctx, { [run.agent_id]: 'working' }), result, teaser, path: `?notification=${run.id}` })
        }
        case 'trial_no_first_job': {
            const coworker = ctx.team[0]
            if (!coworker) return null
            return trialNoFirstJobMessage({ ...voice, imageUrl: board(ctx, {}), coworker: coworker.name, path: agentPath(coworker.id) })
        }
        case 'trial_idea_for_you': {
            const coworker = ctx.team[0]
            if (!coworker) return null
            const { company, context } = await ideaContext(ctx)
            const idea = await weeklyIdeaPhrase(context, ctx.language)
            if (!idea) return null
            return trialIdeaForYouMessage({ ...voice, imageUrl: board(ctx, {}), company, idea, path: agentPath(coworker.id) })
        }
        case 'trial_anything_blocking':
            return trialAnythingBlockingMessage({ ...voice, imageUrl: board(ctx, 'offline'), lastDay: lastChatDay(ctx), path: HOME_PATH })
        case 'trial_needs_your_ok': {
            const run = ctx.waiting
            const action = run && (await pendingActionPhrase(run.message, ctx.language))
            if (!run?.agent_id || !action) return null
            return trialNeedsYourOkMessage({ ...voice, imageUrl: board(ctx, { [run.agent_id]: 'waiting_human' }), action, path: `?notification=${run.id}` })
        }
        case 'trial_connect_ai':
        case 'trial_invite_team': {
            const coworker = ctx.team[0]
            if (!coworker) return null
            const build = key === 'trial_connect_ai' ? trialConnectAiMessage : trialInviteTeamMessage
            return build({ ...voice, imageUrl: board(ctx, {}), coworker: coworker.name, path: key === 'trial_connect_ai' ? '?panel=ai_providers' : '?members=1' })
        }
        case 'trial_connect_channels': {
            const coworker = ctx.team[0]
            if (!coworker) return null
            const words = fallbackWords(ctx.language)
            const { data } = await selectMaybeSingle(ctx.supabase, 'workspace_onboarding', ['answers'] as const, { workspace_id: ctx.workspaceId })
            const tool = firstWorkTool(data?.answers) ?? words.aWorkTool
            const { context } = await ideaContext(ctx)
            const action = (await workActionPhrase(context, tool, ctx.language)) ?? words.aWorkAction
            return trialConnectChannelsMessage({ ...voice, imageUrl: board(ctx, {}), coworker: coworker.name, tool, action, path: '?panel=vault' })
        }
        case 'trial_more_time': {
            const coworker = ctx.team[0]
            if (!coworker) return null
            const token = createActionLinkToken({ action: 'more_time', userId: ctx.userId, workspaceId: ctx.workspaceId, expiresAt: ctx.now.getTime() + ACTION_LINK_TTL_MS })
            return trialMoreTimeMessage({ ...voice, imageUrl: board(ctx, 'working'), coworker: coworker.name, path: `${ACTION_LINK_PATH}/${token}` })
        }
        case 'trial_week_recap':
            return trialWeekRecapMessage({ ...voice, imageUrl: board(ctx, 'working'), taskCount: doneRuns.length, path: HOME_PATH })
    }
}

async function sweepWorkspace(supabase: Client, workspace: TrialWorkspace, now: Date): Promise<{ sent: TrialMessageKey } | { skipped: string } | null> {
    if (!workspace.trial_started_at || !workspace.trial_ends_at) return null
    const slot = openTrialSlot(new Date(workspace.trial_started_at), new Date(workspace.trial_ends_at), now)
    if (!slot) return null

    const userId = await ownerOf(supabase, workspace.id)
    if (!userId) return { skipped: 'no_owner' }
    // Checked before any model or engine is asked anything: most refusals are a missing number.
    const recipient = await loadWhatsAppRecipient(supabase, userId, 'marketing')
    if (!recipient.ok) return { skipped: recipient.reason }

    const team = await loadTeam(supabase, workspace.id)
    if (!team.length) return { skipped: 'no_coworker' }

    const { data: runLog } = await selectMany(
        supabase,
        'notifications',
        RUN_COLUMNS,
        { workspace_id: workspace.id, agent_id: { notNull: true }, created_at: { gte: slot.startedAt.toISOString() } },
        { column: 'created_at', ascending: false },
        RUN_LOG_LIMIT,
    )
    const runs: Run[] = runLog ?? []
    const waiting = await waitingRequest(supabase, team, runs)

    const signals = await signalsOf(supabase, { id: workspace.id, startedAt: slot.startedAt, cancelled: !!workspace.subscription_cancel_at }, userId, runs, waiting, now)
    const pick = pickTrialMessage(signals, slot, now)
    if ('skip' in pick) return pick.skip === 'nothing_to_say' || pick.skip === 'daily_cap' ? null : { skipped: pick.skip }

    const [firstName, language] = await Promise.all([loadFirstName(supabase, userId), loadWhatsAppLanguage(supabase, userId, workspace.id)])
    const ctx: Context = { supabase, workspaceId: workspace.id, userId, now, team, firstName, language: templateLanguage(pick.key, language), runs, waiting }
    const message = await messageFor(ctx, pick.key)
    if (!message) return { skipped: `${pick.key}: no_phrase` }

    // One message per trial day, and one trial per workspace: `trial_ends_at` is never cleared and
    // gates a second one in basePlanCheckoutParams.
    const result = await deliverWhatsApp(supabase, { userId, workspaceId: workspace.id, message, dedupeKey: `trial:${workspace.id}:day${pick.day}` })
    if (result.sent) return { sent: pick.key }
    return result.reason === 'duplicate' ? null : { skipped: `${pick.key}: ${result.reason}` }
}

/**
 * Every workspace still in its trial whose daily slot is open gets at most one message, to its
 * owner. `only` narrows the sweep to a few workspaces, which is how it is tried by hand.
 */
export async function sweepTrialSequence(supabase: Client, now: Date, only?: number[]): Promise<TrialSequenceReport> {
    const { data } = await selectMany(
        supabase,
        'workspaces',
        ['id', 'trial_started_at', 'trial_ends_at', 'subscription_cancel_at'] as const,
        {
            subscription_status: 'trialing',
            trial_started_at: { notNull: true },
            trial_ends_at: { gt: now.toISOString() },
            ...(only ? { id: only } : {}),
        },
        { column: 'trial_ends_at', ascending: false },
    )
    const workspaces: TrialWorkspace[] = data ?? []
    const report: TrialSequenceReport = { considered: workspaces.length, sent: [], skipped: [] }

    for (const workspace of workspaces) {
        try {
            const outcome = await sweepWorkspace(supabase, workspace, now)
            if (!outcome) continue
            if ('sent' in outcome) report.sent.push({ workspaceId: workspace.id, key: outcome.sent })
            else report.skipped.push(`${workspace.id}: ${outcome.skipped}`)
        } catch (err) {
            report.skipped.push(`${workspace.id}: ${errorMessage(err)}`)
        }
    }

    return report
}
