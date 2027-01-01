import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agentKindPolicy, reportBestEffortFailure, type MessageAuthor } from '@rerun/contracts'
import { after } from 'next/server'
import { memberActor } from '@/app/api/_auth/access'
import type { Database } from '@/app/api/database.types'
import { conversationAt, recentConversation, startChannelTurn, type ChannelConversation, type ChannelTurnOutcome } from '@/app/api/_services/channel-turn.service'
import { holdWhileAsleep } from '@/app/api/_services/held-signals.service'
import { memberIdsByEmail } from '@/app/api/_services/member-emails.service'
import { replyAs } from '@/app/api/_services/reply.service'
import { wakeIfAsleep, WORKSPACE_WAKING } from '@/app/api/_services/workspace-sleep.service'
import { ApiError } from '@/lib/api-error'
import { channelAnswers, conversationTitle } from '@/lib/apps/channel-conversation'
import { claimQuota, connectionScope } from '@/lib/apps/connections'
import { DAILY_WAKE_LIMIT, dayKey } from '@/lib/apps/quotas'
import { teamsCardSealer } from '@/lib/apps/teams/card-sealer'
import { answeredCard, cardReply, messageReply, openCardAction, settledCard, type CardAction, type InvokeReply } from '@/lib/apps/teams/cards'
import { forgetPlace, rememberPlace } from '@/lib/apps/teams/chats'
import { botCredentialsOf } from '@/lib/apps/teams/connections'
import { readMember, replaceCard, sendText, sendTyping, type BotLine } from '@/lib/apps/teams/connector'
import {
    attachedFiles,
    channelKey,
    chatIdOf,
    chatKeyPrefix,
    frameTeamsMessage,
    isChannelActivity,
    parseChannelKey,
    readableTeamsText,
    repliesIn,
    threadIdOf,
    wakeDecision,
    type TeamsActivity,
    type TeamsSender,
    type WakeReason,
} from '@/lib/apps/teams/events'
import { TEAMS_APP_SLUG } from '@/lib/apps/teams/org-token'
import { workspaceBrand } from '@/lib/brand/workspace'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type SessionUpdate = Database['public']['Tables']['sessions']['Update']

export type TeamsConnection = {
    id: string
    workspace_id: number
    label: string | null
    status: string
    pause_reason: string | null
    provider_account_id: string | null
    provider_credentials: string | null
    connected_by: string | null
}

// --- Who wrote ---

type Sender = TeamsSender & { memberId: string | null }

// Only a full account of the customer's own organization is matched to a member of the workspace by email:
// another organization could hand out any address it likes. Someone Teams would not describe is read as from
// outside: what they may approve hangs on it. Teams describes who writes in a channel by its team, never by
// the thread.
async function senderOf(supabase: Client, workspaceId: number, line: BotLine, activity: TeamsActivity, tenantId: string): Promise<Sender> {
    const { channelData, conversation, from } = activity
    const roster = channelData?.team?.id ?? conversation?.id
    const unread = (err: unknown) => {
        reportBestEffortFailure(err, 'teams sender not read')
        return null
    }
    const known = roster && from?.id ? await readMember(line, roster, from.id).catch(unread) : null
    const email = (known?.email || known?.userPrincipalName)?.toLowerCase() ?? null
    const external = known?.tenantId !== tenantId
    const guest = known?.userRole === 'guest'
    const memberId = email && !external && !guest ? ((await memberIdsByEmail(supabase, workspaceId)).get(email) ?? null) : null
    return { name: known?.name || from?.name || 'Someone in Teams', email, member: !!memberId, guest, external, memberId }
}

// --- Which conversation ---

function conversationOf(supabase: Client, agentId: string, tenantId: string, activity: TeamsActivity, now: Date): Promise<ChannelConversation> {
    const address = { tenantId, conversationId: repliesIn(activity) }
    if (isChannelActivity(activity)) return conversationAt(supabase, agentId, channelKey(address))
    return recentConversation(supabase, agentId, chatKeyPrefix(address), channelKey(address, activity.id), now)
}

async function threadHasConversation(supabase: Client, agentId: string, tenantId: string, activity: TeamsActivity): Promise<boolean> {
    if (!isChannelActivity(activity)) return false
    const { data } = await selectMaybeSingle(supabase, 'sessions', ['id'] as const, { agent_id: agentId, channel: channelKey({ tenantId, conversationId: repliesIn(activity) }) })
    return !!data
}

/**
 * Whether a message may be for the coworker. Allowed to follow its threads, its bot receives every message of
 * its channels: the ones that are not for it are dropped here, before anything is written about them.
 */
export async function mayBeForCoworker(supabase: Client, connectionId: string, tenantId: string, activity: TeamsActivity): Promise<boolean> {
    if (wakeDecision(activity, false).wake) return true
    if (!wakeDecision(activity, true).wake) return false
    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id'] as const, { connection_id: connectionId })
    return !!binding && threadHasConversation(supabase, binding.agent_id, tenantId, activity)
}

function placeName({ channelData }: TeamsActivity): string {
    const channel = channelData?.channel?.name
    const team = channelData?.team?.name
    if (!channel && !team) return 'a channel'
    // The General channel comes without a name.
    return `the channel ${channel || 'General'}${team ? ` of ${team}` : ''}`
}

// --- Where the coworker is ---

const isBot = (activity: TeamsActivity) => (account: { id?: string }) => !!account.id && account.id === activity.recipient?.id

// Taken out of one private or shared channel, the coworker is still in the team.
const leftOneChannel = ({ channelData }: TeamsActivity) => channelData?.eventType === 'channelMemberRemoved'

async function followPlaces(supabase: Client, connectionId: string, activity: TeamsActivity, now: Date): Promise<void> {
    if (leftOneChannel(activity)) return
    const left = activity.type === 'installationUpdate' ? activity.action === 'remove' : !!activity.membersRemoved?.some(isBot(activity))
    if (left) return forgetPlace(supabase, connectionId, activity, now)
    const joined = activity.type === 'installationUpdate' ? activity.action === 'add' : !!activity.membersAdded?.some(isBot(activity)) || activity.channelData?.eventType === 'teamRenamed'
    if (joined) await rememberPlace(supabase, connectionId, activity, now)
}

/**
 * Acts on one verified, deduplicated activity of a coworker's bot: a team or a chat it joins or leaves is
 * kept, a message meant for it starts or continues its conversation, with the bot typing. Its answer is
 * posted by the engine webhook once the run ends.
 */
export async function handleTeamsActivity(supabase: Client, connection: TeamsConnection, activity: TeamsActivity, now = new Date()): Promise<void> {
    if (activity.type === 'installationUpdate' || activity.type === 'conversationUpdate') return followPlaces(supabase, connection.id, activity, now)
    const bot = botCredentialsOf(connection)
    if (!bot || activity.type !== 'message' || !activity.serviceUrl || !activity.conversation?.id || !activity.id) return
    const line: BotLine = { bot, serviceUrl: activity.serviceUrl }

    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id', 'wake_on_events', 'allowed_chats'] as const, { connection_id: connection.id })
    if (!binding) return
    const { data: agent } = await selectMaybeSingle(supabase, 'agents', ['id', 'name', 'kind', 'space_id', 'engine_agent_id', 'disabled_at'] as const, { id: binding.agent_id })
    if (!agent?.engine_agent_id || agentKindPolicy(agent.kind).conversations === 'per-member') return
    const { data: app } = await selectMaybeSingle(supabase, 'workspace_apps', ['status', 'provider_team_id'] as const, { workspace_id: connection.workspace_id, app_slug: TEAMS_APP_SLUG })
    const tenantId = app?.provider_team_id
    if (!tenantId) return

    const decision = wakeDecision(activity, await threadHasConversation(supabase, agent.id, tenantId, activity), binding.wake_on_events)
    if (!decision.wake) return
    if (isChannelActivity(activity) && binding.allowed_chats && !binding.allowed_chats.includes(chatIdOf(activity.conversation.id))) return
    await rememberPlace(supabase, connection.id, activity, now)

    const conversationId = repliesIn(activity)
    const answers = channelAnswers({ provider: 'Microsoft Teams', brandName: (await workspaceBrand(connection.workspace_id)).name, startAgain: 'mention me in a new thread' })
    const say = (text: string) => sendText(line, conversationId, text).catch(err => reportBestEffortFailure(err, 'teams reply not posted'))
    // In a thread it only follows, nobody wrote to it: it stays quiet rather than say under every message of
    // the thread why it does not work.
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
    const conversation = await conversationOf(supabase, agent.id, tenantId, activity, now)
    if (conversation.archived) {
        if (asked) await say(answers.archived)
        return
    }
    const typing = () => sendTyping(line, conversationId).catch(err => reportBestEffortFailure(err, 'teams typing not shown'))
    // Kept until the machine is back, then handled as if it had just come in.
    if (await holdWhileAsleep(connection.workspace_id, { kind: 'teams', connectionId: connection.id, activity })) return void (await typing())
    if (!(await claimQuota(supabase, connectionScope(connection.id), 'wake', [dayKey(now)], [DAILY_WAKE_LIMIT]))) {
        if (asked) await say(answers.limitReached)
        return
    }

    await typing()
    const sender = await senderOf(supabase, connection.workspace_id, line, activity, tenantId)
    const text = readableTeamsText(activity.text ?? '')
    const outcome = await startTurn(supabase, connection, { ...agent, engine_agent_id: agent.engine_agent_id }, { activity, conversation, sender, text, reason: decision.reason, now }).catch(async (err): Promise<null> => {
        // Teams does not send a message again once it was answered: the person hears it failed.
        console.error('[apps:teams] could not start the coworker', err)
        await say(answers.notStarted)
        return null
    })
    if (outcome?.kind === 'archived') await say(answers.archived)
    if (outcome?.kind === 'awaited') await say(outcome.refusal)
    if (outcome?.kind === 'busy') await say(answers.busy)
}

type Turn = { activity: TeamsActivity; conversation: ChannelConversation; sender: Sender; text: string; reason: WakeReason; now: Date }
type RunningAgent = Parameters<typeof startChannelTurn>[1]['agent']

function startTurn(supabase: Client, connection: TeamsConnection, agent: RunningAgent, { activity, conversation, sender, text, reason, now }: Turn): Promise<ChannelTurnOutcome> {
    const conversationId = activity.conversation?.id ?? ''
    const threadId = isChannelActivity(activity) ? threadIdOf(conversationId) : null
    // The message that opens a thread has nothing before it to read.
    const thread = threadId && threadId !== activity.id ? { channel: chatIdOf(conversationId), thread: threadId } : undefined
    const place = isChannelActivity(activity) ? placeName(activity) : 'a group chat'
    const message = frameTeamsMessage({ text, sender, place, at: activity.timestamp ?? now.toISOString(), reason, files: attachedFiles(activity), thread })
    const author: MessageAuthor | undefined = sender.memberId ? { id: sender.memberId, name: sender.name.slice(0, 80) } : undefined
    return startChannelTurn(supabase, { app: TEAMS_APP_SLUG, connectionId: connection.id, workspaceId: connection.workspace_id, agent, conversation, message, title: conversationTitle(text, 'Microsoft Teams'), author, reason, now })
}

// --- A click on a card ---

// The conversation the card belongs to, when it is one of this coworker's and lives where the click came from.
async function cardConversation(supabase: Client, connectionId: string, action: CardAction, activity: TeamsActivity): Promise<string | null> {
    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id'] as const, { connection_id: connectionId })
    if (!binding) return null
    const { data: session } = await selectMaybeSingle(supabase, 'sessions', ['id', 'channel'] as const, { id: action.conversationId, agent_id: binding.agent_id })
    const address = parseChannelKey(session?.channel)
    return session && address && chatIdOf(address.conversationId) === chatIdOf(activity.conversation?.id ?? '') ? session.id : null
}

/**
 * Answers the card a button names, as the person who clicked: a member of the workspace answers in their own
 * name, anyone else of the organization through whoever put the coworker there, who vouches for it. A spend is
 * a member's call only. The card loses its buttons and says who answered, for everyone.
 */
export async function handleTeamsCardClick(supabase: Client, connection: TeamsConnection, tenantId: string, activity: TeamsActivity): Promise<InvokeReply> {
    const brandName = (await workspaceBrand(connection.workspace_id)).name
    const elsewhere = messageReply(`This card can only be answered in ${brandName} now.`)
    const action = openCardAction(activity.value, teamsCardSealer)
    const bot = botCredentialsOf(connection)
    if (!action || !bot || !activity.serviceUrl || !activity.conversation?.id || connection.status !== 'connected') return elsewhere
    const sessionId = await cardConversation(supabase, connection.id, action, activity)
    if (!sessionId) return elsewhere

    const line: BotLine = { bot, serviceUrl: activity.serviceUrl }
    const sender = await senderOf(supabase, connection.workspace_id, line, activity, tenantId)
    if ((sender.external || sender.guest) && action.kind !== 'question') return messageReply(`Only people of this organization can approve here. Ask one of them, or answer in ${brandName}.`)
    if (action.kind === 'spend' && !sender.memberId) return messageReply(`Only a member of the ${brandName} workspace can approve a spend. Ask one of them, or answer in ${brandName}.`)
    const actingId = sender.memberId ?? connection.connected_by
    const actor = actingId ? await memberActor(connection.workspace_id, actingId) : null
    if (!actor) return elsewhere
    if (await wakeIfAsleep(connection.workspace_id)) return messageReply(WORKSPACE_WAKING)

    const settle = (card: object): InvokeReply => {
        const { conversation, replyToId } = activity
        // The answer to the click redraws the card for the person who clicked: the others get it from here.
        if (conversation?.id && replyToId) after(() => replaceCard(line, conversation.id as string, replyToId, card).catch(err => reportBestEffortFailure(err, 'teams card not updated')))
        return cardReply(card)
    }
    const author: MessageAuthor = { id: actor.userId, name: (sender.memberId ? sender.name : `${sender.name} (Teams)`).slice(0, 80) }
    const reply = action.decision === 'answer' ? { action: 'reply' as const, toolCallId: action.toolCallId, text: action.answer ?? '' } : { action: action.decision, toolCallId: action.toolCallId }
    try {
        const { runId } = await replyAs(actor, author, sessionId, reply)
        const { error } = await supabase.from('sessions').update<SessionUpdate>({ channel_run_id: runId }).eq('id', sessionId)
        if (error) reportBestEffortFailure(error, 'teams run not linked to its conversation')
    } catch (err) {
        if (err instanceof ApiError && err.code === 'conversationArchived') return messageReply(`This conversation was archived in ${brandName}. Restore it there to answer this card.`)
        if (err instanceof ApiError && err.status === 409) return settle(settledCard(action))
        console.error('[apps:teams] a card was not answered', err)
        return messageReply(`Your answer did not reach the coworker. Try again, or answer in ${brandName}.`)
    }
    return settle(answeredCard(action, sender.name))
}
