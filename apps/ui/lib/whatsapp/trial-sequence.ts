// The WhatsApp sequence between the start and the end of a trial: one message a day at most, to ask
// its owner for the actions that make a trial pay off, then offer more days to those who need them.
// No 'server-only', like the rest of this folder: a Trigger.dev task runs it.
import { DAY_MS, CLIENT_PLATFORMS, errorMessage, isStoreProvider } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { earliestMember } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { foremanUseCases, type ForemanAnswers } from '@/lib/foreman/phase'
import { loadFirstName } from '@/ee/lib/lifecycle/recipient'
import type { StoredAgentIdeas } from '@/lib/agent-ideas/stored'
import { loadTeam, type TeamMember, type TeamStatus } from '@/lib/og/team-board'
import { companyNameFromAnswers } from '@/lib/onboarding/box-name'
import { selectCount, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { reportWhatsAppMessage } from './analytics'
import { loadWhatsAppRecipient } from './recipient'
import { deliverWhatsApp, loadWhatsAppLanguage, whatsappRefusalSeed } from './send'
import { teamBoardUrl } from './team'
import { workActionPhrase } from './trial-phrases'
import { isFirstSweepOfSlot, openTrialSlot, pickTrialMessage, slotOpensAt, type TrialAction, type TrialMessageKey, type TrialSignals } from './trial-sequence-decide'
import { firstWorkTool } from '@/lib/onboarding/work-tools'
import { loadMoreTimeFacts, moreTimeTier } from '@/ee/lib/billing/more-time'
import { ACTION_LINK_PATH, ACTION_LINK_TTL_MS, createActionLinkToken } from '@/ee/lib/billing/action-link'
import {
    trialConnectAiMessage,
    trialConnectChannelsMessage,
    trialInviteTeamMessage,
    trialMobileAppMessage,
    trialMoreTimeLightMessage,
    trialMoreTimeMessage,
    isTemplateApproved,
    fallbackWords,
    templateLanguage,
    WHATSAPP_TEMPLATES,
    type WhatsAppLanguage,
    type WhatsAppMessage,
} from './templates'

type Client = SupabaseClient<Database>

const RUN_LOG_LIMIT = 500
// The redirect that sends a phone to its own store (app/get-app/route.ts).
const GET_APP_PATH = 'get-app'

// The emails of the trial's calendar, by the action they ask for.
const EMAILED_ACTIONS: Record<string, TrialAction> = { connect_ai: 'ai', connect_tool: 'tool', team_invite: 'team' }
// What W2 tells the model about the jobs already done, so its phrase is the person's own.
const RUN_COLUMNS = ['kind', 'message'] as const

export type TrialSequenceReport = { considered: number; sent: Array<{ workspaceId: number; key: TrialMessageKey }>; skipped: string[] }

type TrialWorkspace = { id: number; trial_started_at: string | null; trial_ends_at: string | null; subscription_cancel_at: string | null; billing_provider: string | null }

type Run = { kind: string; message: string }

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
}

// A store's trial runs its own length and is paid in the store: it is asked for the same actions, never
// offered the three more days.
async function signalsOf(supabase: Client, workspace: { id: number; startedAt: Date; cancelled: boolean; storeBilled: boolean }, userId: string, now: Date): Promise<TrialSignals> {
    const [{ data: phone }, { data: sent }, { data: steps }, { data: emails }, { data: appDays }, { data: phones }] = await Promise.all([
        selectMaybeSingle(supabase, 'user_phones', ['whatsapp_replied_at'] as const, { user_id: userId }),
        selectMany(supabase, 'whatsapp_messages', ['created_at', 'template_key'] as const, { user_id: userId, created_at: { gte: workspace.startedAt.toISOString() } }, { column: 'created_at', ascending: false }),
        selectMany(supabase, 'workspace_getting_started', ['item'] as const, { workspace_id: workspace.id }),
        selectMany(supabase, 'lifecycle_emails', ['sequence_key'] as const, { workspace_id: workspace.id, sequence_key: Object.keys(EMAILED_ACTIONS), sent_at: { gte: new Date(now.getTime() - DAY_MS).toISOString() } }),
        selectCount(supabase, 'app_build_days', { user_id: userId }),
        selectCount(supabase, 'device_tokens', { user_id: userId, platform: [...CLIENT_PLATFORMS], revoked_at: { isNull: true } }),
    ])
    const done = new Set((steps ?? []).map(row => row.item))
    const moreTime = workspace.storeBilled ? null : await loadMoreTimeFacts(supabase, workspace.id, userId)

    return {
        cancelled: workspace.cancelled,
        repliedAt: phone?.whatsapp_replied_at ? new Date(phone.whatsapp_replied_at) : null,
        lastWhatsAppAt: sent?.[0] ? new Date(sent[0].created_at) : null,
        done: { ai: done.has('ai_provider'), tool: done.has('work_tool'), team: done.has('invite') },
        sent: new Set((sent ?? []).map(row => row.template_key)),
        sendable: isTemplateApproved,
        emailedRecently: new Set((emails ?? []).flatMap(row => EMAILED_ACTIONS[row.sequence_key] ?? [])),
        moreTimeOffered: moreTime && moreTimeTier(moreTime, now),
        hasMobileApp: (appDays ?? 0) > 0 || (phones ?? 0) > 0,
    }
}

function board(ctx: Context, status: TeamStatus): string {
    return teamBoardUrl(ctx.team, status)
}

async function ideaContext(ctx: Context): Promise<string> {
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
    return lines.filter(Boolean).join('\n')
}

// Null when the message has nothing true and specific enough to say.
async function messageFor(ctx: Context, key: TrialMessageKey): Promise<WhatsAppMessage | null> {
    const voice = { firstName: ctx.firstName, language: ctx.language }

    switch (key) {
        case 'trial_connect_ai':
            return trialConnectAiMessage({ language: ctx.language, imageUrl: board(ctx, {}), path: '?panel=ai_providers' })
        case 'trial_invite_team':
            return trialInviteTeamMessage({ language: ctx.language, imageUrl: board(ctx, {}), path: '?members=1' })
        case 'trial_connect_channels': {
            const words = fallbackWords(ctx.language)
            const { data } = await selectMaybeSingle(ctx.supabase, 'workspace_onboarding', ['answers'] as const, { workspace_id: ctx.workspaceId })
            const tool = firstWorkTool(data?.answers)
            const action = tool && (await workActionPhrase(await ideaContext(ctx), tool, ctx.language))
            const named = tool && action ? { tool, action } : { tool: words.aWorkTool, action: words.aWorkAction }
            return trialConnectChannelsMessage({ language: ctx.language, imageUrl: board(ctx, {}), ...named, path: '?panel=vault' })
        }
        case 'trial_mobile_app':
            return trialMobileAppMessage({ ...voice, imageUrl: board(ctx, 'working'), path: GET_APP_PATH })
        case 'trial_more_time': {
            const coworker = ctx.team[0]
            if (!coworker) return null
            const token = createActionLinkToken({ action: 'more_time', userId: ctx.userId, workspaceId: ctx.workspaceId, expiresAt: ctx.now.getTime() + ACTION_LINK_TTL_MS })
            return trialMoreTimeMessage({ ...voice, imageUrl: board(ctx, 'working'), coworker: coworker.name, path: `${ACTION_LINK_PATH}/${token}` })
        }
        case 'trial_more_time_light': {
            const token = createActionLinkToken({ action: 'more_time', userId: ctx.userId, workspaceId: ctx.workspaceId, expiresAt: ctx.now.getTime() + ACTION_LINK_TTL_MS })
            return trialMoreTimeLightMessage({ language: ctx.language, imageUrl: board(ctx, 'working'), path: `${ACTION_LINK_PATH}/${token}` })
        }
    }
}

async function sweepWorkspace(supabase: Client, workspace: TrialWorkspace, now: Date): Promise<{ sent: TrialMessageKey } | { skipped: string } | null> {
    if (!workspace.trial_started_at || !workspace.trial_ends_at) return null
    const slot = openTrialSlot(new Date(workspace.trial_started_at), new Date(workspace.trial_ends_at), now)
    if (!slot) return null

    const userId = await earliestMember(supabase, workspace.id)
    if (!userId) return { skipped: 'no_owner' }

    // Checked before anything else: most refusals are a missing number. The refusal is the day's
    // message not leaving, so it is told under that message, on the slot's first sweep only.
    const recipient = await loadWhatsAppRecipient(supabase, userId, 'marketing')
    if (!recipient.ok && !isFirstSweepOfSlot(slot, now)) return { skipped: recipient.reason }

    const signals = await signalsOf(supabase, { id: workspace.id, startedAt: slot.startedAt, cancelled: !!workspace.subscription_cancel_at, storeBilled: isStoreProvider(workspace.billing_provider) }, userId, now)
    const pick = pickTrialMessage(signals, slot, now)
    if ('skip' in pick) return pick.skip === 'nothing_to_say' || pick.skip === 'daily_cap' ? null : { skipped: pick.skip }

    const dedupeKey = `trial:${workspace.id}:day${pick.day}`
    if (!recipient.ok) {
        const language = templateLanguage(pick.key, await loadWhatsAppLanguage(supabase, userId, workspace.id))
        await reportWhatsAppMessage(supabase, {
            userId,
            workspaceId: workspace.id,
            message: { key: pick.key, category: WHATSAPP_TEMPLATES[pick.key].category, language },
            status: 'refused',
            reason: recipient.reason,
            seed: whatsappRefusalSeed(dedupeKey),
            at: slotOpensAt(slot),
        })
        return { skipped: recipient.reason }
    }

    const team = await loadTeam(supabase, workspace.id)
    if (!team.length) return { skipped: 'no_coworker' }

    const [firstName, language, { data: runLog }] = await Promise.all([
        loadFirstName(supabase, userId),
        loadWhatsAppLanguage(supabase, userId, workspace.id),
        selectMany(supabase, 'notifications', RUN_COLUMNS, { workspace_id: workspace.id, agent_id: { notNull: true }, created_at: { gte: slot.startedAt.toISOString() } }, { column: 'created_at', ascending: false }, RUN_LOG_LIMIT),
    ])
    const runs: Run[] = runLog ?? []
    const ctx: Context = { supabase, workspaceId: workspace.id, userId, now, team, firstName, language: templateLanguage(pick.key, language), runs }
    const message = await messageFor(ctx, pick.key)
    if (!message) return { skipped: `${pick.key}: no_phrase` }

    // One message per trial day, and one trial per workspace: `trial_ends_at` is never cleared and
    // gates a second one in basePlanCheckoutParams.
    const result = await deliverWhatsApp(supabase, { userId, workspaceId: workspace.id, message, dedupeKey, at: slotOpensAt(slot) })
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
        ['id', 'trial_started_at', 'trial_ends_at', 'subscription_cancel_at', 'billing_provider'] as const,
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
