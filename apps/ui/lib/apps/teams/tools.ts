import { htmlToText } from '@rerun/contracts'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { AppToolRefusal, type AppScope, type AppTool, type AppToolContext } from '../tools'
import { channelsOf, placeName, serviceUrlOf, teamsOf, type TeamsPlace } from './chats'
import { microsoftCall, MicrosoftError } from './client'
import { microsoftUrl } from './config'
import { botCredentialsOf, openBotSecrets } from './connections'
import { openDirectChat, openThread, readMembers, readTeam, sendText, type BotLine, type TeamsMember } from './connector'
import { inThread, threadIdOf } from './events'
import type { QuotaAction } from './quotas'
import { teamsMessages } from './text'
import { channelReadToken, type BotCredentials } from './tokens'

// What a coworker does in Teams besides answering where it was asked, which the hub posts on its own. Every
// call acts as the coworker's own bot: it reaches the teams it was added to, and the people who can write to it.

export const TEAMS_SCOPES = {
    channels: { summary: 'the channels of the teams you were added to, and reading the latest messages of one' },
} satisfies Record<string, AppScope>

type TeamsTool = AppTool<QuotaAction, keyof typeof TEAMS_SCOPES>

const channel = { type: 'string', description: 'A channel id (19:…) or its name, e.g. Sales, or Marketing > Sales when two teams have one. You only reach the teams you were added to.' }
const text = { type: 'string', description: 'What to write, in Markdown' }

type Account = { bot: BotCredentials; tenantId: string; connectionId: string }

const supabase = () => createServiceRoleClient()

async function accountOf({ connectionId }: AppToolContext): Promise<Account> {
    const { data } = await selectMaybeSingle(supabase(), 'app_connections', ['provider_account_id', 'provider_credentials'] as const, { id: connectionId })
    const bot = data && botCredentialsOf(data)
    const secrets = openBotSecrets(data?.provider_credentials ?? null)
    if (!bot || !secrets) throw new AppToolRefusal('You are not in Microsoft Teams yet: an admin has to add you first. Nothing was sent.')
    return { bot, tenantId: secrets.tenantId, connectionId }
}

// Microsoft's own words for a call it refuses, said the way the coworker can act on.
function refusalOf(err: unknown): never {
    if (err instanceof MicrosoftError) {
        if (err.status === 403) throw new AppToolRefusal('Teams does not let you reach that: ask someone to add you to the team, or the person to add you in Teams first. Nothing was sent.')
        if (err.status === 404) throw new AppToolRefusal('Teams knows no such channel, thread or person. Check it with list_channels or find_user. Nothing was sent.')
        if (err.status === 413) throw new AppToolRefusal('That message is too long for Teams. Shorten it. Nothing was sent.')
        if (err.status === 429) throw new AppToolRefusal(`Teams asked you to slow down. Wait ${err.retryAfter ?? 30} seconds before the next Teams call.`)
    }
    throw err
}

const lineTo = ({ bot }: Account, serviceUrl: string): BotLine => ({ bot, serviceUrl })

const channelsFor = ({ connectionId, bot }: Account) => channelsOf(supabase(), connectionId, bot)

async function channelNamed(account: Account, value: unknown): Promise<TeamsPlace> {
    const asked = String(value ?? '')
        .trim()
        .replace(/^#/, '')
    const channels = await channelsFor(account)
    const byId = channels.find(item => item.channel.id === asked.split(';')[0])
    if (byId) return byId
    const wanted = asked.toLowerCase()
    const named = channels.filter(place => place.channel.name.toLowerCase() === wanted || placeName(place).toLowerCase() === wanted)
    if (named.length === 1) return named[0]
    if (named.length > 1) throw new AppToolRefusal(`Several teams have a channel named ${asked}: ${named.map(placeName).join(', ')}. Name one of them. Nothing was sent.`)
    throw new AppToolRefusal(`You are in no team with a channel named ${asked}. Ask someone to add you to the team, or call list_channels. Nothing was sent.`)
}

const directoryIdOf = (member: TeamsMember) => member.aadObjectId ?? member.objectId ?? member.id

async function people(account: Account): Promise<TeamsMember[]> {
    const teams = await teamsOf(supabase(), account.connectionId)
    const members = (await Promise.all(teams.map(team => readMembers(lineTo(account, team.serviceUrl), team.id)))).flat()
    return [...new Map(members.map(member => [directoryIdOf(member), member])).values()]
}

const addressesOf = (member: TeamsMember) => [member.email, member.userPrincipalName].flatMap(address => (address ? [address.toLowerCase()] : []))

async function personId(account: Account, value: unknown): Promise<string> {
    const asked = String(value ?? '').trim()
    if (!asked.includes('@')) return asked
    const member = (await people(account)).find(candidate => addressesOf(candidate).includes(asked.toLowerCase()))
    if (!member) throw new AppToolRefusal('Nobody with that email is in the teams you were added to. Check it with find_user. Nothing was sent.')
    return directoryIdOf(member)
}

type GraphMessage = { id: string; createdDateTime?: string; deletedDateTime?: string | null; messageType?: string; subject?: string | null; body?: { contentType?: string; content?: string }; from?: { user?: { displayName?: string }; application?: { displayName?: string } } | null; attachments?: { name?: string | null }[] }

const readable = (message: GraphMessage) => {
    const files = (message.attachments ?? []).flatMap(item => (item.name ? [item.name] : []))
    return {
        thread: message.id,
        at: message.createdDateTime,
        from: message.from?.user?.displayName ?? message.from?.application?.displayName ?? 'someone',
        ...(message.subject ? { subject: message.subject } : {}),
        text: message.body?.contentType === 'html' ? htmlToText(message.body.content ?? '') : (message.body?.content ?? ''),
        ...(files.length ? { files } : {}),
    }
}

const written = (message: GraphMessage) => !message.deletedDateTime && (message.messageType ?? 'message') === 'message'

// Only Microsoft Graph hands a channel's messages back, with the permission the team gave when it added the
// coworker.
async function channelReader(account: Account, { team, channel: item }: TeamsPlace): Promise<<T>(path: string) => Promise<T>> {
    const directoryId = team.directoryId ?? (await readTeam(lineTo(account, team.serviceUrl), team.id)).aadGroupId
    if (!directoryId) throw new AppToolRefusal('That team cannot be read. Ask someone to remove you from it and add you again.')
    const token = await channelReadToken(account.bot, account.tenantId)
    return path => microsoftCall({ url: `${microsoftUrl('graph')}/v1.0/teams/${directoryId}/channels/${encodeURIComponent(item.id)}/messages${path}`, token })
}

export const TEAMS_TOOLS: TeamsTool[] = [
    {
        name: 'post_message',
        description: 'Post a message in a Teams channel, or in one of its threads. Your answer to the conversation you are in is already posted for you: use this only to write somewhere else.',
        inputSchema: { type: 'object', properties: { channel, text, thread: { type: 'string', description: 'The id of the thread’s first message, to write in that thread' } }, required: ['channel', 'text'] },
        quota: { action: 'post' },
        run: async (context, params) => {
            const account = await accountOf(context)
            try {
                const found = await channelNamed(account, params.channel)
                const line = lineTo(account, found.team.serviceUrl)
                const [first, ...rest] = teamsMessages(String(params.text))
                if (!first) throw new AppToolRefusal('That message is empty. Nothing was sent.')
                let conversationId = params.thread ? inThread(found.channel.id, String(params.thread)) : null
                if (conversationId) await sendText(line, conversationId, first)
                else conversationId = (await openThread(line, account.tenantId, found.channel.id, first)).conversationId
                for (const chunk of rest) await sendText(line, conversationId, chunk)
                return { sent: true, team: found.team.name, channel: found.channel.name, thread: threadIdOf(conversationId) ?? undefined }
            } catch (err) {
                refusalOf(err)
            }
        },
    },
    {
        name: 'send_dm',
        description: 'Send a direct message to someone in Teams, named by their id or their email. They need to share a team with you or to have added you.',
        inputSchema: { type: 'object', properties: { person: { type: 'string', description: 'Their id from find_user, or their email' }, text }, required: ['person', 'text'] },
        quota: { action: 'post' },
        run: async (context, params) => {
            const account = await accountOf(context)
            try {
                const line = lineTo(account, await serviceUrlOf(supabase(), account.connectionId))
                const chat = await openDirectChat(line, account.tenantId, await personId(account, params.person))
                for (const chunk of teamsMessages(String(params.text))) await sendText(line, chat, chunk)
                return { sent: true }
            } catch (err) {
                refusalOf(err)
            }
        },
    },
    {
        name: 'read_thread',
        description: 'Read a thread of a Teams channel: its first message and its latest replies, with who wrote each.',
        inputSchema: { type: 'object', properties: { channel, thread: { type: 'string', description: 'The id of the thread’s first message' } }, required: ['channel', 'thread'] },
        run: async (context, params) => {
            const account = await accountOf(context)
            try {
                const read = await channelReader(account, await channelNamed(account, params.channel))
                const root = encodeURIComponent(String(params.thread))
                const [first, replies] = await Promise.all([read<GraphMessage>(`/${root}`), read<{ value: GraphMessage[] }>(`/${root}/replies?$top=50`)])
                const inOrder = [...replies.value].sort((a, b) => (a.createdDateTime ?? '').localeCompare(b.createdDateTime ?? ''))
                return { messages: [first, ...inOrder].filter(written).map(message => ({ ...readable(message), thread: undefined })) }
            } catch (err) {
                refusalOf(err)
            }
        },
    },
    {
        name: 'find_user',
        description: 'Find someone in the teams you were added to by their email or part of their name: their id, name and email.',
        inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'An email, or part of a name' } }, required: ['query'] },
        run: async (context, params) => {
            const account = await accountOf(context)
            const query = String(params.query).trim().toLowerCase()
            const members = await people(account).catch(refusalOf)
            const matching = members.filter(member => (query.includes('@') ? addressesOf(member).includes(query) : member.name?.toLowerCase().includes(query)))
            return { people: matching.slice(0, 10).map(member => ({ id: directoryIdOf(member), name: member.name, ...(addressesOf(member)[0] ? { email: addressesOf(member)[0] } : {}) })) }
        },
    },
    {
        name: 'list_channels',
        scope: 'channels',
        description: 'The channels of the Teams teams you were added to.',
        inputSchema: { type: 'object', properties: {} },
        run: async context => {
            const channels = await channelsFor(await accountOf(context)).catch(refusalOf)
            return { channels: channels.map(({ team, channel: item }) => ({ id: item.id, team: team.name, name: item.name })) }
        },
    },
    {
        name: 'read_channel',
        scope: 'channels',
        description: 'The latest messages that open a thread in a Teams channel, newest first. Each gives the thread read_thread takes.',
        inputSchema: { type: 'object', properties: { channel, limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many messages, at most 50' } }, required: ['channel'] },
        clamp: { limit: { default: 20, max: 50 } },
        run: async (context, params) => {
            const account = await accountOf(context)
            try {
                const read = await channelReader(account, await channelNamed(account, params.channel))
                return { messages: (await read<{ value: GraphMessage[] }>(`?$top=${Number(params.limit)}`)).value.filter(written).map(readable) }
            } catch (err) {
                refusalOf(err)
            }
        },
    },
]
