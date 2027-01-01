import { parseApprovalDecisions, parseHitlReply, pendingApprovals } from '@rerun/contracts'
import { extractText, listMessages } from '../db/repos/messages.js'
import { parseJsonOr } from '../lib/json.js'
import { productText } from '../brand/brand.js'
import type { RunContext } from '../runtime/context.js'
import { canonicalHitlName } from './builtin/hitl.js'
import type { PooledMcp } from './mcp-pool.js'
import type { RunMcpServer } from './mcp-relay.js'
import { mcpToolReads } from './read-only.js'

// A connection the person asked to be asked on (`askBeforeWriting`, a post on X): a tool of it that
// writes runs only once the person approved that very call on a request_approval card, and only once.
// The engine holds it, not the model, and not the hub, which never sees the conversation.

type StoredMessage = { role: string; contentJson: string }
type ContentPart = { type?: string; toolName?: string; toolCallId?: string; input?: unknown }

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim()

const shown = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value))

// The detail the card has to carry, word for word, for this call: the tool, then every argument by its
// name. A yes to a message is no yes to a post of the same text, nor to part of it.
export function approvalDetail(tool: string, args: Record<string, unknown>): string {
    const fields = Object.keys(args)
        .sort()
        .flatMap(key => {
            const values = (Array.isArray(args[key]) ? (args[key] as unknown[]) : [args[key]]).filter(value => value !== undefined && value !== null && value !== '').map(shown)
            return values.length > 0 ? [`${key}: ${values.join(', ')}`] : []
        })
    return [tool, ...fields].join(' · ')
}

function approvalRequestIn(content: unknown): { card: string; details: string[] } | null {
    if (!Array.isArray(content)) return null
    const call = (content as ContentPart[]).findLast(part => part?.type === 'tool-call' && canonicalHitlName(part.toolName) === 'request_approval')
    if (!call) return null
    const items = pendingApprovals(typeof call.input === 'object' && call.input !== null ? (call.input as Record<string, unknown>) : {})
    return { card: call.toolCallId ?? '', details: items.map(item => item.detail ?? '') }
}

const isHitlReply = (message: StoredMessage) => parseHitlReply(extractText(parseJsonOr(message.contentJson, null))) !== null

export type ApprovedCalls = { card: string; details: Set<string> }

// What the latest approval card of the task said yes to, each item by its detail. A card declined, not
// answered yet, or followed by a free message of the person grants nothing.
export function approvedCalls(messages: StoredMessage[]): ApprovedCalls | null {
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role !== 'assistant') continue
        const request = approvalRequestIn(parseJsonOr(messages[i].contentJson, null))
        if (!request) continue
        const [reply, ...afterReply] = messages.slice(i + 1).filter(message => message.role === 'user')
        const decisions = reply ? parseApprovalDecisions(extractText(parseJsonOr(reply.contentJson, null))) : null
        if (!decisions || afterReply.some(message => !isHitlReply(message))) return null
        const details = decisions.flatMap((decision, index) => (decision.decision === 'approved' && request.details[index] ? [normalize(request.details[index])] : []))
        return { card: request.card, details: new Set(details) }
    }
    return null
}

const approvedByRun = new WeakMap<RunContext, Promise<ApprovedCalls | null>>()

// Read once per run: the person's reply is still on its way to the database when the run starts.
function runApprovals(ctx: RunContext): Promise<ApprovedCalls | null> {
    let approved = approvedByRun.get(ctx)
    if (!approved) {
        approved = Promise.resolve(ctx.userTurnStored)
            .then(() => listMessages(ctx.agent.id, ctx.sessionId))
            .then(approvedCalls)
        approvedByRun.set(ctx, approved)
    }
    return approved
}

// The calls that ran on a yes. A post the model sends again (a retry after a timeout, a later run of the
// same task) is not posted twice. Kept in memory: an engine restart forgets it.
const ranOnApproval = new Set<string>()

// Thrown, never returned: what a call returns is read as the server's own text, which the screening
// withholds when it gives orders, as this one does.
function held(fields: { detail?: string; instruction: string }): Error {
    return new Error(JSON.stringify({ status: 'needs_approval', ...fields }))
}

// `approved`: the details of the last yes, none of which is this call's. Told only to ask, a model that
// had put part of the detail on the card told the person the call had gone through.
function refusal(ctx: RunContext, server: string, tool: string, detail: string, approved: ReadonlySet<string> = new Set()): Error {
    if (!ctx.agent.config.tools.requestApproval) {
        return held({ instruction: productText(`Not run: the user asked to approve what you write through "${server}", and nobody here can approve it. Tell the user to switch on Approvals for you, or to switch off Ask before posting on this app in the Vault.`) })
    }
    return held({
        detail,
        instruction: `${approved.size > 0 ? 'Not run, and still waiting: the last card the user approved carried another detail than the one above.' : `Not run: the user asked to approve what you write through "${server}" first.`} Call request_approval with one item for this call: its action in the user's words, and as its detail the whole detail above, word for word, from "${tool}" to the last character, not only the text to send: a yes to any other detail does not run this call. End your turn. Once approved, call ${tool} again with the same arguments.`,
    })
}

const ALREADY_RAN = "Not run: this exact call already ran once on the user's yes. To run it again, ask again with request_approval."

export function askingServers(declared: { name: string; askBeforeWriting?: boolean }[]): Set<string> {
    return new Set(declared.filter(server => server.askBeforeWriting).map(server => server.name))
}

// The same connection, with the tools that write held until the person approved the call.
export function askingMcp(server: PooledMcp, ctx: RunContext): PooledMcp {
    const reading = new Set(server.tools.filter(mcpToolReads).map(tool => tool.name))
    return {
        ...server,
        call: async (name, args, options) => {
            if (reading.has(name)) return server.call(name, args, options)
            const detail = approvalDetail(name, args)
            const approved = await runApprovals(ctx)
            if (!approved?.details.has(normalize(detail))) throw refusal(ctx, server.name, name, detail, approved?.details)
            const key = [ctx.agent.id, ctx.sessionId, approved.card, normalize(detail)].join('\u0000')
            if (ranOnApproval.has(key)) throw held({ instruction: ALREADY_RAN })
            ranOnApproval.add(key)
            try {
                const result = await server.call(name, args, options)
                if (result.isError) ranOnApproval.delete(key)
                return result
            } catch (err) {
                ranOnApproval.delete(key)
                throw err
            }
        },
    }
}

export function askingWhereAsked(servers: PooledMcp[], asking: Set<string>, ctx: RunContext): PooledMcp[] {
    return asking.size === 0 ? servers : servers.map(server => (asking.has(server.name) ? askingMcp(server, ctx) : server))
}

// For a CLI, which reaches the servers through the engine's relays: a server that asks and has no
// relay would be dialed by the CLI itself, past the hold, so it goes without it.
export function askingRunServers(servers: RunMcpServer[], asking: Set<string>, ctx: RunContext): RunMcpServer[] {
    if (asking.size === 0) return servers
    return servers.flatMap(server => {
        if (!asking.has(server.name)) return [server]
        return server.relay ? [{ ...server, relay: askingMcp(server.relay, ctx) }] : []
    })
}
