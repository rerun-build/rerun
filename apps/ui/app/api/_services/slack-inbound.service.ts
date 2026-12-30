import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agentKindPolicy, type MessageAuthor, reportBestEffortFailure } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { memberActor } from '@/app/api/_auth/access'
import { ApiError } from '@/lib/api-error'
import { conversationAt, recentConversation, startChannelTurn, type ChannelConversation, type ChannelTurnOutcome } from '@/app/api/_services/channel-turn.service'
import { holdWhileAsleep } from '@/app/api/_services/held-signals.service'
import { wakeIfAsleep, WORKSPACE_WAKING } from '@/app/api/_services/workspace-sleep.service'
import { replyAs } from '@/app/api/_services/reply.service'
import { memberIdsByEmail } from '@/app/api/_services/member-emails.service'
import { channelAnswers, conversationTitle } from '@/lib/apps/channel-conversation'
import { claimQuota, connectionScope, markNeedsReconnect } from '@/lib/apps/connections'
import { DAILY_WAKE_LIMIT, dayKey } from '@/lib/apps/quotas'
import { slackApi } from '@/lib/apps/slack/client'
import { answeredCard, decodeCardAction } from '@/lib/apps/slack/cards'
import { homeView } from '@/lib/apps/slack/home'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import { openAppSecrets } from '@/lib/apps/slack/connections'
import {
    RERUN_METADATA_TYPE,
    channelKey,
    dmKeyPrefix,
    frameSlackMessage,
    readableSlackText,
    wakeDecision,
    type SlackMessageEvent,
    type SlackSender,
    type WakeReason,
} from '@/lib/apps/slack/events'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type SessionUpdate = Database['public']['Tables']['sessions']['Update']

export type SlackConnection = {
    id: string
    workspace_id: number
    label: string | null
    status: string
    pause_reason: string | null
    provider_account_id: string | null
    provider_member_id: string | null
    provider_credentials: string | null
}

export type SlackEnvelope = { team_id?: string; event_id?: string; event_time?: number; event?: SlackMessageEvent }

// --- Small Slack calls, best effort where a failure changes nothing for the person ---

async function react(botToken: string, channel: string, ts: string, name: string): Promise<void> {
    await slackApi('reactions.add', botToken, { channel, timestamp: ts, name }).catch(err => reportBestEffortFailure(err, 'slack reaction not set'))
}

async function postInThread(botToken: string, channel: string, threadTs: string | undefined, text: string, hops = 0): Promise<void> {
    await slackApi('chat.postMessage', botToken, { channel, thread_ts: threadTs, text, metadata: { event_type: RERUN_METADATA_TYPE, event_payload: { hops } } })
}

type SlackUser = { team_id?: string; real_name?: string; name?: string; is_bot?: boolean; is_restricted?: boolean; is_ultra_restricted?: boolean; is_stranger?: boolean; tz?: string; profile?: { email?: string; display_name?: string; real_name?: string } }

async function slackUser(botToken: string, userId: string): Promise<SlackUser | null> {
    return slackApi<{ user: SlackUser }>('users.info', botToken, { user: userId }).then(
        answer => answer.user,
        () => null,
    )
}

// --- Who wrote ---

type Sender = SlackSender & { memberId: string | null; timezone: string | null }

// Someone of another company in a shared channel (Slack Connect) belongs to another team; a guest
// is restricted in the customer's own. Only a full member of the customer's Slack is matched to a
// member of the workspace by email: another company's Slack could hand out any email it likes.
// Someone Slack would not describe is read as from outside: what they may approve hangs on it.
async function senderOf(supabase: Client, workspaceId: number, botToken: string, event: SlackMessageEvent, teamId: string): Promise<Sender> {
    if (!event.user) return { name: event.bot_profile?.name ?? 'An AI coworker', email: null, member: false, guest: false, external: false, bot: true, memberId: null, timezone: null }
    const user = await slackUser(botToken, event.user)
    const email = user?.profile?.email?.toLowerCase() ?? null
    const external = !user || !!user.is_stranger || (!!user.team_id && user.team_id !== teamId)
    const guest = !!(user?.is_restricted || user?.is_ultra_restricted)
    const memberId = email && !external && !guest ? ((await memberIdsByEmail(supabase, workspaceId)).get(email) ?? null) : null
    return {
        name: user?.profile?.real_name || user?.real_name || user?.profile?.display_name || user?.name || 'Someone in Slack',
        email,
        member: !!memberId,
        guest,
        external,
        bot: !!user?.is_bot,
        memberId,
        timezone: user?.tz ?? null,
    }
}

// --- Which conversation ---

function conversationOf(supabase: Client, agentId: string, teamId: string, event: SlackMessageEvent, reason: WakeReason, now: Date): Promise<ChannelConversation> {
    const channel = event.channel as string
    if (reason !== 'dm') return conversationAt(supabase, agentId, channelKey(teamId, channel, event.thread_ts ?? (event.ts as string)))
    return recentConversation(supabase, agentId, dmKeyPrefix(teamId, channel), channelKey(teamId, channel, event.ts as string), now)
}

async function threadHasConversation(supabase: Client, agentId: string, teamId: string, event: SlackMessageEvent): Promise<boolean> {
    if (!event.thread_ts || !event.channel) return false
    const { data } = await selectMaybeSingle(supabase, 'sessions', ['id'] as const, { agent_id: agentId, channel: channelKey(teamId, event.channel, event.thread_ts) })
    return !!data
}

/**
 * Acts on one verified, deduplicated event of a coworker's Slack app: an uninstall signs it out, a
 * message that is meant for it starts or continues its conversation, with a 👀 on the message. Its
 * answer is posted by the engine webhook once the run ends.
 */
export async function handleSlackEvent(supabase: Client, connection: SlackConnection, envelope: SlackEnvelope, now = new Date()): Promise<void> {
    const event = envelope.event
    if (!event) return

    if (event.type === 'app_uninstalled' || event.type === 'tokens_revoked') {
        // A removal of ours deletes the row first: its own uninstall event is no news.
        // A coworker paused for its slot stays paused: allowed again, it would come back unpaid.
        if (connection.status === 'connected') await markNeedsReconnect(supabase, connection, 'slack', 'uninstalled')
        return
    }

    if (event.type === 'app_home_opened') {
        if (event.tab === 'home' && event.user && connection.status !== 'needs_reconnect') await publishSlackHome(supabase, connection, event.user)
        return
    }

    const botToken = openAppSecrets(connection.provider_credentials)?.botToken
    if (!botToken || !event.channel || !event.ts) return

    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id', 'wake_on_events', 'allowed_chats'] as const, { connection_id: connection.id })
    if (!binding) return
    const { data: agent } = await selectMaybeSingle(supabase, 'agents', ['id', 'name', 'kind', 'space_id', 'engine_agent_id', 'disabled_at'] as const, { id: binding.agent_id })
    if (!agent?.engine_agent_id || agentKindPolicy(agent.kind).conversations === 'per-member') return

    const { data: app } = await selectMaybeSingle(supabase, 'workspace_apps', ['status', 'provider_team_id'] as const, { workspace_id: connection.workspace_id, app_slug: 'slack' })
    // The Slack this workspace connected, not the envelope's team: in a shared channel the envelope
    // may name the Slack of whoever wrote, who would then no longer read as someone from outside.
    const teamId = app?.provider_team_id ?? envelope.team_id
    if (!teamId) return

    const decision = wakeDecision(event, { botUserId: connection.provider_member_id, appId: connection.provider_account_id }, await threadHasConversation(supabase, agent.id, teamId, event), binding.wake_on_events)
    if (!decision.wake) return
    if (decision.reason !== 'dm' && binding.allowed_chats && !binding.allowed_chats.includes(event.channel)) return
    const answers = channelAnswers({ provider: 'Slack', brandName: (await workspaceBrand(connection.workspace_id)).name, startAgain: 'mention me in a new thread' })
    const replyThread = decision.reason === 'dm' ? undefined : (event.thread_ts ?? event.ts)
    const say = (text: string) => postInThread(botToken, event.channel as string, replyThread, text, decision.hops + 1).catch(err => reportBestEffortFailure(err, 'slack reply not posted'))
    // In a thread it only follows, nobody wrote to it: it stays quiet rather than say under every
    // message of the thread why it does not work.
    const asked = decision.reason !== 'thread'

    if (connection.status === 'paused' || app?.status !== 'active') {
        if (asked) await say(answers.paused(connection.pause_reason))
        return
    }
    if (connection.status !== 'connected') return
    if (agent.disabled_at) {
        if (asked) await say(answers.switchedOff)
        return
    }
    const conversation = await conversationOf(supabase, agent.id, teamId, event, decision.reason, now)
    if (conversation.archived) {
        if (asked) await say(answers.archived)
        return
    }
    // Kept until the machine is back, then handled as if it had just come in: the 👀 says it was seen.
    if (await holdWhileAsleep(connection.workspace_id, { kind: 'slack', connectionId: connection.id, envelope })) return react(botToken, event.channel, event.ts, 'eyes')
    if (!(await claimQuota(supabase, connectionScope(connection.id), 'wake', [dayKey(now)], [DAILY_WAKE_LIMIT]))) {
        if (asked) await say(answers.limitReached)
        return
    }

    await react(botToken, event.channel, event.ts, 'eyes')
    const sender = await senderOf(supabase, connection.workspace_id, botToken, event, teamId)
    const text = readableSlackText(event.text ?? '', { botUserId: connection.provider_member_id, coworkerName: agent.name })
    const channelLabel = decision.reason === 'dm' ? 'a direct message' : `the channel ${event.channel}`
    const thread = decision.reason !== 'dm' && event.thread_ts ? { channel: event.channel, threadTs: event.thread_ts } : undefined
    const message = frameSlackMessage({ text, sender, channelLabel, at: new Date((envelope.event_time ?? now.getTime() / 1000) * 1000), reason: decision.reason, files: event.files ?? [], thread })
    const author: MessageAuthor | undefined = sender.memberId ? { id: sender.memberId, name: sender.name.slice(0, 80), ...(sender.timezone ? { timezone: sender.timezone } : {}) } : undefined

    let outcome: ChannelTurnOutcome
    try {
        outcome = await startChannelTurn(supabase, { app: 'slack', connectionId: connection.id, workspaceId: connection.workspace_id, agent: { ...agent, engine_agent_id: agent.engine_agent_id }, conversation, message, title: conversationTitle(text, 'Slack'), author, reason: decision.reason, now })
    } catch (err) {
        // Slack does not deliver an event again once it was answered: the person hears it failed.
        console.error('[apps:slack] could not start the coworker', err)
        await react(botToken, event.channel, event.ts, 'x')
        await say(answers.notStarted)
        return
    }
    // The machine holds it archived while the hub did not: the 👀 is already there, so it says why
    // nothing follows.
    if (outcome.kind === 'archived') await say(answers.archived)
    if (outcome.kind === 'awaited' || outcome.kind === 'busy') {
        await react(botToken, event.channel, event.ts, 'hourglass_flowing_sand')
        await say(outcome.kind === 'awaited' ? outcome.refusal : answers.busy)
    }
}

// --- A click on a card ---

export type SlackInteraction = {
    type?: string
    user?: { id?: string }
    channel?: { id?: string }
    message?: { ts?: string; blocks?: object[] }
    actions?: { value?: string }[]
}

async function ephemeral(botToken: string, channel: string, user: string, text: string): Promise<void> {
    await slackApi('chat.postEphemeral', botToken, { channel, user, text }).catch(err => reportBestEffortFailure(err, 'slack ephemeral not posted'))
}

/**
 * Answers the card a button names, as the person who clicked: a member of the workspace answers in
 * their own name, anyone else of the Slack through the admin who put the coworker there, who vouches
 * for the Slack. A spend is a member's call only. The card loses its buttons and says who answered;
 * one already answered (in Rerun, or by a quicker click) says so instead.
 */
export async function handleSlackInteraction(supabase: Client, connection: SlackConnection & { connected_by: string | null }, payload: SlackInteraction): Promise<void> {
    if (payload.type !== 'block_actions') return
    const action = decodeCardAction(payload.actions?.[0]?.value)
    const botToken = openAppSecrets(connection.provider_credentials)?.botToken
    const channel = payload.channel?.id
    const clicker = payload.user?.id
    const ts = payload.message?.ts
    if (!action || !botToken || !channel || !clicker || !ts) return

    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id'] as const, { connection_id: connection.id })
    const { data: session } = binding ? await selectMaybeSingle(supabase, 'sessions', ['id', 'channel'] as const, { id: action.conversationId, agent_id: binding.agent_id }) : { data: null }
    if (!session?.channel?.includes(`:${channel}:`)) return
    const brandName = (await workspaceBrand(connection.workspace_id)).name

    const { data: app } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id'] as const, { workspace_id: connection.workspace_id, app_slug: 'slack' })
    const sender = await senderOf(supabase, connection.workspace_id, botToken, { type: 'message', user: clicker }, app?.provider_team_id ?? '')
    if (sender.external && action.kind !== 'question') {
        await ephemeral(botToken, channel, clicker, `Only people of this Slack can approve here. Ask one of them, or answer in ${brandName}.`)
        return
    }
    if (action.kind === 'spend' && !sender.memberId) {
        await ephemeral(botToken, channel, clicker, `Only a member of the ${brandName} workspace can approve a spend. Ask one of them, or answer in ${brandName}.`)
        return
    }
    const actingId = sender.memberId ?? connection.connected_by
    const actor = actingId ? await memberActor(connection.workspace_id, actingId) : null
    if (!actor) {
        await ephemeral(botToken, channel, clicker, `This card can only be answered in ${brandName} now.`)
        return
    }
    const author: MessageAuthor = { id: actor.userId, name: (sender.memberId ? sender.name : `${sender.name} (Slack)`).slice(0, 80), ...(sender.timezone ? { timezone: sender.timezone } : {}) }
    const reply = action.decision === 'answer' ? { action: 'reply' as const, toolCallId: action.toolCallId, text: action.answer ?? '' } : { action: action.decision, toolCallId: action.toolCallId }

    if (await wakeIfAsleep(connection.workspace_id)) return ephemeral(botToken, channel, clicker, WORKSPACE_WAKING)
    try {
        const { runId } = await replyAs(actor, author, session.id, reply)
        await supabase.from('sessions').update<SessionUpdate>({ channel_run_id: runId }).eq('id', session.id)
    } catch (err) {
        if (err instanceof ApiError && err.code === 'conversationArchived') {
            await ephemeral(botToken, channel, clicker, `This conversation was archived in ${brandName}. Restore it there to answer this card.`)
            return
        }
        if (err instanceof ApiError && err.status === 409) {
            await slackApi('chat.update', botToken, { channel, ts, text: 'Already answered', blocks: answeredCard(payload.message ?? {}, action, 'someone else, already') }).catch(err => reportBestEffortFailure(err, 'slack card not updated'))
            return
        }
        await ephemeral(botToken, channel, clicker, `Your answer did not reach the coworker. Try again, or answer in ${brandName}.`)
        throw err
    }
    await slackApi('chat.update', botToken, { channel, ts, text: 'Answered', blocks: answeredCard(payload.message ?? {}, action, `<@${clicker}>`) }).catch(err => reportBestEffortFailure(err, 'slack card not updated'))
}

// --- The Home tab ---

// Drawn again each time someone opens it, so it always shows the coworker as it is now.
async function publishSlackHome(supabase: Client, connection: SlackConnection, viewer: string): Promise<void> {
    const botToken = openAppSecrets(connection.provider_credentials)?.botToken
    if (!botToken) return
    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id'] as const, { connection_id: connection.id })
    if (!binding) return
    const { data: agent } = await selectMaybeSingle(supabase, 'agents', ['id', 'name', 'description'] as const, { id: binding.agent_id })
    if (!agent) return
    // Only the viewer's own DM conversations: a title says what someone asked, and the Home tab is
    // open to everyone in the Slack.
    const { data: app } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id'] as const, { workspace_id: connection.workspace_id, app_slug: 'slack' })
    const dm = await slackApi<{ channel: { id: string } }>('conversations.open', botToken, { users: viewer }).catch(() => null)
    const { data: recent } = app?.provider_team_id && dm ? await selectMany(supabase, 'sessions', ['title', 'updated_at'] as const, { agent_id: agent.id, channel: { ilike: `${dmKeyPrefix(app.provider_team_id, dm.channel.id)}%` } }, { column: 'updated_at', ascending: false }, 5) : { data: [] }
    const brand = await workspaceBrand(connection.workspace_id)
    const coworkerUrl = `${brandAppUrl(brand).replace(/\/$/, '')}/?${new URLSearchParams({ agent: agent.id })}`
    const view = homeView({ name: agent.name, role: agent.description, botUserId: connection.provider_member_id, brandName: brand.name, recent: (recent ?? []).map(row => ({ title: row.title, updatedAt: row.updated_at })), coworkerUrl })
    await slackApi('views.publish', botToken, { user_id: viewer, view })
}
