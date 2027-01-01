import { trimSlash } from '@/lib/net/trim-slash'
import { microsoftCall, retrying } from './client'
import { cardAttachment } from './cards'
import { botToken, type BotCredentials } from './tokens'

// What a coworker's bot does in Teams, through the Bot Connector. Every call goes to the address Teams gave
// with the organization's messages (its region), which the hub keeps with each chat.

export const DEFAULT_SERVICE_URL = 'https://smba.trafficmanager.net/teams/'

export type BotLine = { bot: BotCredentials; serviceUrl: string }

const busy = (err: { status: number }) => err.status === 429 || err.status === 502 || err.status === 503

async function connector<T>({ bot, serviceUrl }: BotLine, method: 'GET' | 'POST' | 'PUT', path: string, json?: object): Promise<T> {
    const token = await botToken(bot)
    return retrying(() => microsoftCall<T>({ method, url: `${trimSlash(serviceUrl)}/v3${path}`, token, json }), { when: busy, attempts: 4 })
}

const conversationPath = (conversationId: string) => `/conversations/${encodeURIComponent(conversationId)}`

async function send(line: BotLine, conversationId: string, activity: object): Promise<string | null> {
    return (await connector<{ id?: string }>(line, 'POST', `${conversationPath(conversationId)}/activities`, activity)).id ?? null
}

const message = (text: string) => ({ type: 'message', textFormat: 'markdown', text })

export const sendText = (line: BotLine, conversationId: string, text: string) => send(line, conversationId, message(text))

export const sendTyping = (line: BotLine, conversationId: string) => send(line, conversationId, { type: 'typing' })

export const sendCard = (line: BotLine, conversationId: string, card: { summary: string; content: object }) => send(line, conversationId, { type: 'message', summary: card.summary, attachments: [cardAttachment(card.content)] })

export async function replaceCard(line: BotLine, conversationId: string, activityId: string, content: object): Promise<void> {
    await connector(line, 'PUT', `${conversationPath(conversationId)}/activities/${encodeURIComponent(activityId)}`, { type: 'message', attachments: [cardAttachment(content)] })
}

const botAccount = ({ bot }: BotLine) => ({ id: `28:${bot.appId}` })

// The person's own chat with the coworker, opened if it was not yet. `userId` is their id in the organization
// or in Teams.
export async function openDirectChat(line: BotLine, tenantId: string, userId: string): Promise<string> {
    return (await connector<{ id: string }>(line, 'POST', '/conversations', { bot: botAccount(line), members: [{ id: userId }], isGroup: false, tenantId, channelData: { tenant: { id: tenantId } } })).id
}

// A new thread of a channel. Teams answers with the thread's own conversation.
export async function openThread(line: BotLine, tenantId: string, channelId: string, text: string): Promise<{ conversationId: string; messageId: string | null }> {
    const opened = await connector<{ id: string; activityId?: string }>(line, 'POST', '/conversations', { bot: botAccount(line), isGroup: true, tenantId, channelData: { channel: { id: channelId }, tenant: { id: tenantId } }, activity: message(text) })
    return { conversationId: opened.id, messageId: opened.activityId ?? null }
}

export type TeamsMember = { id: string; name?: string; email?: string; userPrincipalName?: string; aadObjectId?: string; objectId?: string; tenantId?: string; userRole?: string }

export const readMember = (line: BotLine, conversationId: string, memberId: string) => connector<TeamsMember>(line, 'GET', `${conversationPath(conversationId)}/members/${encodeURIComponent(memberId)}`)

const MEMBER_PAGES = 10

export async function readMembers(line: BotLine, conversationId: string): Promise<TeamsMember[]> {
    const members: TeamsMember[] = []
    let next: string | undefined
    for (let page = 0; page < MEMBER_PAGES; page++) {
        const query = new URLSearchParams({ pageSize: '500', ...(next ? { continuationToken: next } : {}) })
        const answer = await connector<{ members?: TeamsMember[]; continuationToken?: string }>(line, 'GET', `${conversationPath(conversationId)}/pagedmembers?${query}`)
        members.push(...(answer.members ?? []))
        next = answer.continuationToken || undefined
        if (!next) break
    }
    return members
}

export type TeamsChannel = { id: string; name: string }

// The General channel comes without a name.
export async function readChannels(line: BotLine, teamId: string): Promise<TeamsChannel[]> {
    const { conversations } = await connector<{ conversations?: { id: string; name?: string | null }[] }>(line, 'GET', `/teams/${encodeURIComponent(teamId)}/conversations`)
    return (conversations ?? []).map(channel => ({ id: channel.id, name: channel.name || 'General' }))
}

export const readTeam = (line: BotLine, teamId: string) => connector<{ id: string; name?: string; aadGroupId?: string }>(line, 'GET', `/teams/${encodeURIComponent(teamId)}`)
