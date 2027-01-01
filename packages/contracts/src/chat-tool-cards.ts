import { z } from 'zod'

import { brainChangeOf, type BrainChange } from './brain.js'
import { fileCardSchema, tableCardSchema, type FileCard, type TableCard } from './chat-card.js'
import { mcpRegisterCardOf, type McpRegisterCard } from './chat-mcp-register-card.js'
import { toolNameOf } from './chat-tool-name.js'
import { JOIN_MEETING_TOOL, meetingNeedsMachineSchema, meetingProviderSchema, type MeetingNeedsMachine, type StartedMeeting } from './meeting.js'
import { publishedAccessModeSchema, type PublishedAccessMode } from './published.js'
import { TASK_SHOWN_TOOL, taughtTaskRefSchema } from './taught-task.js'
import { parseHubOutput } from './tool-output.js'

// What a coworker did that the person should see as a card rather than a step, read the same way by
// the web and the mobile app. Each app only draws it.

export type ToolCallPart = { type: string; toolName?: string; state?: string; input?: unknown; output?: unknown }

// The outputs the cards read. Every field may be missing and a value of the wrong type is dropped, so
// an output written by an older or a newer engine falls back to the plain step instead of throwing.
const text = z.string().optional().catch(undefined)
const names = z.array(z.string()).optional().catch(undefined)

const installCompleteOutputSchema = z.looseObject({ status: text, summary: text, activated: z.looseObject({ schedules: names, triggers: names }).optional().catch(undefined) })
const brainProposeOutputSchema = z.looseObject({ status: text, title: text })
const serviceInstallOutputSchema = z.looseObject({ status: text, slug: text, name: text, toolNames: names })
const publishFileOutputSchema = z.looseObject({ status: text, slug: text, url: text, path: text, title: text, access: text, requestedAccess: z.string().nullable().optional().catch(undefined) })
const remoteExecOutputSchema = z.looseObject({ status: text, job: text, computer: text })
const conversationLinkSchema = z.looseObject({
    id: z.string(),
    title: z.string(),
    updatedAt: z.string(),
    firstMessage: z.string().nullable().optional().catch(undefined),
    automationName: z.string().nullable().optional().catch(undefined),
    archived: z.boolean().optional().catch(undefined),
    coworker: z.object({ agentId: z.string(), name: z.string() }).nullable().optional().catch(undefined),
})
const showConversationsOutputSchema = z.looseObject({ status: text, conversations: z.array(z.unknown()).optional().catch(undefined) })
const joinMeetingOutputSchema = z.looseObject({ status: text, meetingId: text, agentId: text, provider: meetingProviderSchema.optional().catch(undefined), title: text, url: text, joinAt: text, requiredSize: text })

function outputOf<S extends z.ZodType>(schema: S, output: unknown): z.output<S> | null {
    const parsed = schema.safeParse(parseHubOutput(output))
    return parsed.success ? parsed.data : null
}

function inputOf(part: ToolCallPart): Record<string, unknown> {
    const input = part.input
    return input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
}

const doneCallName = (part: ToolCallPart) => (part.state === 'output-available' ? toolNameOf(part) : null)

export type ChatCard = { kind: 'table'; card: TableCard } | { kind: 'file'; card: FileCard }

// A picture or a sound Codex generated on a ChatGPT plan comes back shaped like a file card.
const FILE_CARD_TOOLS = new Set(['card_file', 'image_generation', 'sound_generation'])

export function chatCardOf(part: ToolCallPart): ChatCard | null {
    const name = doneCallName(part)
    if (name === 'card_table') {
        const card = tableCardSchema.safeParse(parseHubOutput(part.output))
        return card.success ? { kind: 'table', card: card.data } : null
    }
    if (name && FILE_CARD_TOOLS.has(name)) {
        const card = fileCardSchema.safeParse(parseHubOutput(part.output))
        return card.success ? { kind: 'file', card: card.data } : null
    }
    return null
}

export type EventCard =
    | { kind: 'notification'; message: string }
    | { kind: 'setup'; summary: string; schedules: string[]; triggers: string[] }
    | { kind: 'brain-proposal'; title: string; mode: 'create' | 'edit' }
    | { kind: 'brain-change'; change: BrainChange }

// A notification the coworker sent, a setup it finished, a change to the Brain.
export function eventCardOf(part: ToolCallPart): EventCard | null {
    const name = doneCallName(part)
    if (!name) return null
    const input = inputOf(part)
    if (name === 'notify_user') {
        const undelivered = JSON.stringify(part.output ?? '').includes('Notification not delivered')
        return typeof input.message === 'string' && input.message.trim() && !undelivered ? { kind: 'notification', message: input.message } : null
    }
    if (name === 'install_complete') {
        const out = outputOf(installCompleteOutputSchema, part.output)
        return out?.status === 'complete' ? { kind: 'setup', summary: out.summary ?? '', schedules: out.activated?.schedules ?? [], triggers: out.activated?.triggers ?? [] } : null
    }
    if (name === 'brain_propose') {
        const out = outputOf(brainProposeOutputSchema, part.output)
        return (out?.status === 'proposed' || out?.status === 'updated') && out.title ? { kind: 'brain-proposal', title: out.title, mode: input.baseHash ? 'edit' : 'create' } : null
    }
    const change = brainChangeOf(name, part.output)
    return change ? { kind: 'brain-change', change } : null
}

export type ConnectCard = { kind: 'service-installed'; name: string; toolNames: string[] } | { kind: 'service-needs-auth'; slug: string; name: string } | { kind: 'mcp-server'; card: McpRegisterCard }

// Browsing the catalog stays a step, the agent often looks things up mid-task: only an actual install,
// or a server registered outside the catalog, is worth a card.
export function connectCardOf(part: ToolCallPart): ConnectCard | null {
    const name = doneCallName(part)
    if (name === 'rerun_hub_service_install') {
        const out = outputOf(serviceInstallOutputSchema, part.output)
        if (out?.status === 'installed' && out.name) return { kind: 'service-installed', name: out.name, toolNames: out.toolNames ?? [] }
        if (out?.status === 'needs_auth' && out.slug && out.name) return { kind: 'service-needs-auth', slug: out.slug, name: out.name }
        return null
    }
    if (name === 'mcp_register' || name === 'mcp_login') {
        const card = mcpRegisterCardOf(name, part.input, part.output)
        return card ? { kind: 'mcp-server', card } : null
    }
    return null
}

// `shown`: a coworker brought back a page published earlier (`rerun_hub_show_published`), rather than
// publishing it now. Either way a page or a site is drawn live, any other file as its card.
export type PublishCard = { slug: string; url: string; path: string; title: string; access: PublishedAccessMode; requestedAccess: 'public' | null; shown?: boolean }

const PUBLISH_CARD_CALLS: Record<string, string> = { rerun_hub_publish_file: 'published', rerun_hub_show_published: 'shown' }

// What a coworker published or showed, as the tool output told it at the time: the card reads the link
// again by its slug. A call made before links had an access carries neither its title nor its access:
// it was public.
export function publishCardOf(part: ToolCallPart): PublishCard | null {
    const name = doneCallName(part)
    const status = name ? PUBLISH_CARD_CALLS[name] : undefined
    if (!status) return null
    const out = outputOf(publishFileOutputSchema, part.output)
    if (out?.status !== status || !out.slug) return null
    const access = publishedAccessModeSchema.safeParse(out.access ?? 'public')
    const path = out.path ?? ''
    const card: PublishCard = { slug: out.slug, url: out.url ?? '', path, title: out.title || path || out.slug, access: access.success ? access.data : 'public', requestedAccess: out.requestedAccess === 'public' ? 'public' : null }
    return status === 'shown' ? { ...card, shown: true } : card
}

// A page or a site is drawn live in the chat, any other file as its card. Before the link is read back,
// what the call named decides: a page shown again, an HTML file or a folder (a site), so the window
// does not replace a thumbnail once the link loads.
export function publishedShowsLive(card: PublishCard, link: { kind: string; contentType: string } | null | undefined): boolean {
    if (link) return link.kind === 'site' || link.contentType.startsWith('text/html')
    if (card.shown) return true
    const name = card.path.split('/').pop() ?? ''
    return /\.html?$/i.test(name) || (name !== '' && !name.includes('.'))
}

type TranscriptMessage = { id: string; role: string; parts: ({ type: string; text?: string } & Partial<ToolCallPart>)[] }

// Where each published link is drawn: under the first text the coworker writes after publishing it, as
// the coworker says "the card below". A reloaded transcript splits a turn into one message per step,
// so the text can be in a later message of the same turn; a turn that writes nothing after keeps the
// card on its last message. A link published or shown again keeps its slug: only its latest call is drawn.
export function publishCardsByMessage(messages: TranscriptMessage[]): Map<string, PublishCard[]> {
    const placed = new Map<string, PublishCard[]>()
    let waiting: PublishCard[] = []
    let lastAssistant: string | null = null
    const place = (messageId: string) => {
        if (waiting.length === 0) return
        placed.set(messageId, [...(placed.get(messageId) ?? []), ...waiting])
        waiting = []
    }
    const forget = (slug: string) => {
        waiting = waiting.filter(card => card.slug !== slug)
        for (const [messageId, cards] of placed) {
            const kept = cards.filter(card => card.slug !== slug)
            if (kept.length === cards.length) continue
            if (kept.length > 0) placed.set(messageId, kept)
            else placed.delete(messageId)
        }
    }
    for (const message of messages) {
        if (message.role !== 'assistant') {
            if (lastAssistant) place(lastAssistant)
            lastAssistant = null
            continue
        }
        lastAssistant = message.id
        for (const part of message.parts) {
            if (part.type === 'text' && part.text?.trim()) place(message.id)
            const card = part.type === 'text' ? null : publishCardOf(part)
            if (!card) continue
            forget(card.slug)
            waiting.push(card)
        }
    }
    if (lastAssistant) place(lastAssistant)
    return placed
}

// A task a person showed the coworker on its screen. The call only names it: its card reads it as it stands.
export function shownTaskOf(part: ToolCallPart): { slug: string } | null {
    if (doneCallName(part) !== TASK_SHOWN_TOOL) return null
    return taughtTaskRefSchema.safeParse(part.input).data ?? null
}

export type StartedComputerJob = { computer: string; jobId: string; command: string; label?: string }

// A job on a linked computer outlives the turn that started it: its card follows it live.
export function startedComputerJobOf(part: ToolCallPart): StartedComputerJob | null {
    if (doneCallName(part) !== 'remote_exec') return null
    const out = outputOf(remoteExecOutputSchema, part.output)
    if (out?.status !== 'job_started' || !out.job || !out.computer) return null
    const input = inputOf(part)
    return { computer: out.computer.replace(/^#/, ''), jobId: out.job, command: typeof input.command === 'string' ? input.command : '', label: typeof input.label === 'string' ? input.label : undefined }
}

// A coworker sent into a video call: its card follows the call live, long after the turn ended.
export function startedMeetingOf(part: ToolCallPart): StartedMeeting | null {
    if (doneCallName(part) !== JOIN_MEETING_TOOL) return null
    const out = outputOf(joinMeetingOutputSchema, part.output)
    if (out?.status !== 'joining' || !out.meetingId || !out.agentId || !out.provider || !out.url) return null
    return { meetingId: out.meetingId, agentId: out.agentId, provider: out.provider, title: out.title ?? '', url: out.url, ...(out.joinAt ? { joinAt: out.joinAt } : {}) }
}

// A call the machine is too small for: the card names the size that runs calls.
export function meetingNeedsMachineOf(part: ToolCallPart): MeetingNeedsMachine | null {
    if (doneCallName(part) !== JOIN_MEETING_TOOL) return null
    const out = outputOf(joinMeetingOutputSchema, part.output)
    if (out?.status !== 'needs_machine') return null
    const parsed = meetingNeedsMachineSchema.safeParse({ requiredSize: out.requiredSize })
    return parsed.success ? parsed.data : null
}

// The most conversations a coworker or the Chief of Staff hands back as cards at once.
export const SHOWN_CONVERSATIONS_MAX = 6

// A past conversation handed back to be reopened in one click. `id` is the hub's row, what a tab
// opens; `coworker` is set when the Chief of Staff points into a coworker's chats.
export type ConversationLink = { id: string; title: string; updatedAt: string; firstMessage?: string | null; automationName?: string | null; archived?: boolean; coworker?: { agentId: string; name: string } | null }

const SHOW_CONVERSATIONS_CALLS = new Set(['rerun_hub_show_conversations', 'show_conversations'])

// The conversations a coworker (rerun_hub_show_conversations) or the Chief of Staff (show_conversations)
// found and showed. One the output cannot describe is dropped rather than drawn half.
export function conversationLinksOf(part: ToolCallPart): ConversationLink[] | null {
    const name = doneCallName(part)
    if (!name || !SHOW_CONVERSATIONS_CALLS.has(name)) return null
    const out = outputOf(showConversationsOutputSchema, part.output)
    if (out?.status !== 'shown') return null
    const links = (out.conversations ?? []).flatMap(item => {
        const link = conversationLinkSchema.safeParse(item)
        return link.success ? [link.data] : []
    })
    return links.length > 0 ? links : null
}
