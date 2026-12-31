import 'server-only'

import { agentAddress, agentKindPolicy, isRecord, MESSAGE_PAGE_MAX_TURNS, parseTriggerPayload, untrusted, visibleText, type AgentKind, type TriggerPayload } from '@rerun/contracts'
import { parsePartialJson } from 'ai'
import { z } from 'zod'

import { assertAgentAccess, keepVisible, visibleAgentIds, type Actor } from '@/app/api/_auth/access'
import { idChunks } from '@/lib/chat/filed-threads'
import { EMAIL_TRIGGER_NAME } from '@/lib/email/wake-trigger'
import { getSessionMessagePage } from '@/lib/engine/client'
import { EngineRequestError } from '@/lib/engine/client/errors'
import type { EngineConnection, EngineMessage } from '@/lib/engine/types'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { jsonOrNull } from '@/lib/json'
import { truncateField } from '@/lib/mcp/truncate'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany, type Filters } from '@/supabase/supabase-helpers'

import { memberIdsByEmail } from './member-emails.service'
import { ownerFilterOf } from './session-history.service'
import { getWorkspaceConnection } from './workspace-engine.service'

// The mail of people outside the workspace, read back from the conversations it opened. Nothing of a
// mail is kept in the database: the hub finds the conversations, the machine holds what they say.

// The members' own mail is only told apart once read: a call stops here, full or not, and says where to go on.
const CONVERSATIONS_PER_CALL = 100
const READS_AT_ONCE = 8
const PREVIEW_CHARS = 500
const HEADER_CHARS = 200

const AGENT_COLUMNS = ['id', 'kind', 'name', 'engine_agent_id', 'email_trigger_slug', 'email_level', 'created_at'] as const
const SESSION_COLUMNS = ['id', 'agent_id', 'engine_session_id', 'created_at'] as const

// What `deliverTo` (coworker-email-inbound.service.ts) puts in the trigger's payload.
const mailSchema = z.object({
    from: z.object({ name: z.string().nullish(), address: z.string(), member: z.boolean() }),
    subject: z.string().nullish(),
    text: z.string().nullish(),
    attachments: z.array(z.object({ name: z.string() })).catch([]),
})
type Mail = z.infer<typeof mailSchema>

type MailAgent = { id: string; kind: AgentKind; name: string; engine_agent_id: string | null; email_trigger_slug: string | null; email_level: string }
type MailSession = { id: string; agent_id: string; engine_session_id: string; created_at: string }

type ReceivedEmail = { conversationId: string; agentId: string; coworker: string; receivedAt: string; held: boolean; claimsMember?: true; email: string }
type ReceivedEmailsPage = { emails: ReceivedEmail[]; unreadable: { conversationId: string; agentId: string; receivedAt: string }[]; before: string | null }

type ReadMail = { kind: 'mail'; mail: Mail; held: boolean; cut: boolean } | { kind: 'other' } | { kind: 'unreadable' }

// Set by the engine on a message no model has read, gone once a person runs it (held-trigger.ts).
function isHeldPart(part: unknown): boolean {
    const options = isRecord(part) && isRecord(part.providerOptions) ? part.providerOptions.rerun : null
    return isRecord(options) && isRecord(options.held)
}

// The engine cuts a payload past its limit and says so on a last line: what comes before still names the
// sender, written first.
async function bodyOf({ body, truncated }: TriggerPayload): Promise<unknown> {
    if (!truncated) return jsonOrNull(body)
    const note = body.lastIndexOf('\n… [truncated, ')
    return (await parsePartialJson(note < 0 ? body : body.slice(0, note))).value
}

async function mailIn(message: EngineMessage | undefined, agent: MailAgent): Promise<ReadMail> {
    const content = message ? jsonOrNull(message.contentJson) : null
    const payload = parseTriggerPayload(visibleText(content, ''))
    if (!payload) return { kind: 'unreadable' }
    // A trigger someone made under the same name before the coworker had an address.
    if (agent.email_trigger_slug && payload.slug !== agent.email_trigger_slug) return { kind: 'other' }
    const mail = mailSchema.safeParse(await bodyOf(payload))
    return mail.success ? { kind: 'mail', mail: mail.data, held: Array.isArray(content) && content.some(isHeldPart), cut: payload.truncated } : { kind: 'unreadable' }
}

// The engine pages from the end, and the mail opens the conversation.
async function firstUserMessage(conn: EngineConnection, engineAgentId: string, sessionId: string): Promise<EngineMessage | undefined> {
    let page = await getSessionMessagePage(conn, engineAgentId, sessionId, { turns: MESSAGE_PAGE_MAX_TURNS })
    while (page?.olderCursor) page = await getSessionMessagePage(conn, engineAgentId, sessionId, { turns: MESSAGE_PAGE_MAX_TURNS, before: page.olderCursor })
    return page?.messages.find(message => message.role === 'user')
}

// A conversation the machine refuses is told apart from a machine that does not answer, which fails the call.
async function readMail(conn: EngineConnection, agent: MailAgent, session: MailSession): Promise<ReadMail> {
    if (!agent.engine_agent_id) return { kind: 'unreadable' }
    try {
        return await mailIn(await firstUserMessage(conn, agent.engine_agent_id, session.engine_session_id), agent)
    } catch (err) {
        if (!(err instanceof EngineRequestError)) throw err
        console.error('[received-emails] conversation not read', { session: session.id, status: err.status })
        return { kind: 'unreadable' }
    }
}

async function mailAgentsOf(actor: Actor, agentId: string | undefined): Promise<MailAgent[]> {
    const supabase = createServiceRoleClient()
    const only = agentId ? (await assertAgentAccess(agentId, 'use', actor)).agent.id : undefined
    const [{ data, error }, visible, hasChiefOfStaff] = await Promise.all([
        selectAll(supabase, 'agents', AGENT_COLUMNS, { workspace_id: actor.workspaceId, id: only }, { column: 'created_at', ascending: true }),
        visibleAgentIds(actor),
        workspaceHasChiefOfStaff(actor.workspaceId),
    ])
    if (error) throw new Error(`Failed to read the coworkers of workspace ${actor.workspaceId}: ${error.message}`)
    return keepVisible(data, visible, agent => agent.id).filter(agent => hasChiefOfStaff || agent.kind !== 'foreman')
}

async function readSessions(filters: Filters<'sessions'>, before: string | undefined): Promise<MailSession[]> {
    const { data, error } = await selectMany(
        createServiceRoleClient(),
        'sessions',
        SESSION_COLUMNS,
        { ...filters, source: 'trigger', automation_name: EMAIL_TRIGGER_NAME, created_at: before ? { lt: before } : undefined },
        { column: 'created_at', ascending: false },
        CONVERSATIONS_PER_CALL + 1,
    )
    if (error) throw new Error(`Failed to read the conversations mails opened: ${error.message}`)
    return data ?? []
}

// The newest conversations a mail opened, archived ones included, and whether older ones remain. Those
// of the Chief of Staff are each member's own.
async function mailSessionsOf(actor: Actor, agents: MailAgent[], before: string | undefined): Promise<{ sessions: MailSession[]; more: boolean }> {
    const shared = agents.filter(agent => agentKindPolicy(agent.kind).conversations === 'shared').map(agent => agent.id)
    const owned = agents.filter(agent => agentKindPolicy(agent.kind).conversations !== 'shared').flatMap(agent => {
        const owner = ownerFilterOf(agent, actor)
        return owner ? [{ agent_id: agent.id, ...owner.filter }] : []
    })
    const read = await Promise.all([...idChunks(shared).map(ids => ({ agent_id: ids })), ...owned].map(filters => readSessions(filters, before)))
    const sessions = read.flat().sort((a, b) => b.created_at.localeCompare(a.created_at))
    return { sessions: sessions.slice(0, CONVERSATIONS_PER_CALL), more: sessions.length > CONVERSATIONS_PER_CALL }
}

// Every word of it is the stranger's, so all of it goes inside the block the model reads as information,
// and each piece is cut on its own: a long name never pushes the address out.
function strangersWords({ from, subject, text, attachments }: Mail, cut: boolean): string {
    const address = truncateField(from.address, HEADER_CHARS)
    const lines = [
        `From: ${from.name ? `${truncateField(from.name, HEADER_CHARS)} <${address}>` : address}`,
        `Subject: ${truncateField(subject || '(none)', HEADER_CHARS)}`,
        ...(attachments.length > 0 ? [`Files: ${truncateField(attachments.map(file => file.name).join(', '), PREVIEW_CHARS)}`] : []),
        ...(cut ? ['(A very long email, kept cut: files may be missing from this list.)'] : []),
        '',
        truncateField(text?.trim() || '(no text)', PREVIEW_CHARS),
    ]
    return untrusted('email', lines.join('\n'))
}

export async function listReceivedEmails(actor: Actor, { agentId, limit, before }: { agentId?: string; limit: number; before?: string }): Promise<ReceivedEmailsPage> {
    if (before && Number.isNaN(Date.parse(before))) throw new Error('before must be the value the previous answer gave.')
    const agents = new Map((await mailAgentsOf(actor, agentId)).map(agent => [agent.id, agent]))
    const { sessions, more } = await mailSessionsOf(actor, [...agents.values()], before)
    const opened = sessions.flatMap(session => {
        const agent = agents.get(session.agent_id)
        return agent ? [{ session, agent }] : []
    })
    const page: ReceivedEmailsPage = { emails: [], unreadable: [], before: null }
    if (opened.length === 0) return page

    const [conn, members] = await Promise.all([getWorkspaceConnection(actor.workspaceId), memberIdsByEmail(createServiceRoleClient(), actor.workspaceId)])
    let seen = 0
    while (seen < opened.length && page.emails.length < limit) {
        const batch = opened.slice(seen, seen + READS_AT_ONCE)
        const reads = await Promise.all(batch.map(({ session, agent }) => readMail(conn, agent, session)))
        for (const [index, read] of reads.entries()) {
            if (page.emails.length === limit) break
            seen++
            const { session, agent } = batch[index]
            const place = { conversationId: session.id, agentId: agentAddress(agent), receivedAt: session.created_at }
            if (read.kind === 'unreadable') page.unreadable.push(place)
            if (read.kind !== 'mail' || read.mail.from.member) continue
            const showsMember = members.has(read.mail.from.address.trim().toLowerCase())
            // At `strict` a member on the list is read without being taken as one: still not a stranger.
            if (showsMember && !read.held && agent.email_level === 'strict') continue
            page.emails.push({ ...place, coworker: agent.name, held: read.held, ...(showsMember ? { claimsMember: true as const } : {}), email: strangersWords(read.mail, read.cut) })
        }
    }
    page.before = seen < opened.length || more ? opened[seen - 1].session.created_at : null
    return page
}
