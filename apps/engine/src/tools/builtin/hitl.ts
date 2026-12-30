import { isRecord, isUuid } from '@rerun/contracts'
import { tool, type ModelMessage, type ToolSet } from 'ai'
import { z } from 'zod'
import { productText } from '../../brand/brand.js'
import { decodeJsonString } from '../../lib/json.js'
import type { RunContext } from '../../runtime/context.js'
import { cardCallTiming, type TurnOrder } from '../../agents/turn-order.js'
import type { AgentConfig } from '../../agents/types.js'
import { desktopAvailable } from '../../desktop/session.js'
import { agentMcpServers, vaultServerNote, vaultSignInItems, vaultSignInServerCalled } from '../../vault/runtime.js'
import { catalogAppSignInNote } from '../mcp-index.js'
import { publicHttpUrl } from '../url.js'

export const HITL_TOOL_NAMES = ['ask_user', 'request_approval', 'suggest_service', 'request_secret', 'request_mcp_sign_in', 'request_takeover', 'request_spend', 'request_computer_access', 'request_computer_link', 'request_feature', 'request_health_data'] as const
export type HitlToolName = (typeof HITL_TOOL_NAMES)[number]
export const HITL_TOOL_SET = new Set<string>(HITL_TOOL_NAMES)

// Both CLI providers surface Rerun's builtin tools through the bridged `rerun` MCP server, which
// namespaces them. Claude Code always prefixes `mcp__`; Codex only does when `prefix_mcp_tool_names`
// is on, so accept the bare form too. Antigravity shows them as `mcp_rerun_<tool>`, a name its model
// hands back as it is when it names one in an argument (`tool_call`'s `tool`).
const BRIDGE_PREFIX = /^(?:(?:mcp__)?rerun__|mcp_rerun_)/

export function canonicalBridgeName(name: string | undefined): string {
    return name?.replace(BRIDGE_PREFIX, '') ?? ''
}

export function canonicalHitlName(name: string | undefined): string {
    return canonicalBridgeName(name)
}

export function isHitlToolName(name: string | undefined): boolean {
    return HITL_TOOL_SET.has(canonicalHitlName(name))
}

export type PendingHitl = { toolCallId: string; toolName: string; input: unknown }

// A CLI provider runs the tool itself, and the AI SDK stores what it threw as `error-json`.
const REFUSED_OUTPUTS = new Set(['error-text', 'error-json'])

function rejectedToolCallIds(messages: ModelMessage[]): Set<string> {
    const ids = new Set<string>()
    for (const m of messages) {
        if (!Array.isArray(m.content)) continue
        for (const part of m.content) {
            const p = part as { type?: string; toolCallId?: string; output?: { type?: string } }
            if (p?.type === 'tool-result' && p.toolCallId && REFUSED_OUTPUTS.has(p.output?.type ?? '')) ids.add(p.toolCallId)
        }
    }
    return ids
}

// The last card of the turn, past whatever the model called after it: a CLI runs its whole turn as
// one step, so nothing stops it at the card (RER-772). A card before the last user message was
// answered. A HITL call whose input the model got wrong never reached the user, so the run is not
// waiting on anyone: treating it as pending would pin an unanswerable form above the composer. It
// also ends the search: the chat pins the last card of the turn, so a card behind it never shows.
export function findPendingHitl(messages: ModelMessage[]): PendingHitl | null {
    const rejected = rejectedToolCallIds(messages)
    for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i]
        if (m.role === 'user') return null
        if (!Array.isArray(m.content)) continue
        for (let j = m.content.length - 1; j >= 0; j--) {
            const p = m.content[j] as { type?: string; toolCallId?: string; toolName?: string; input?: unknown }
            if (p?.type !== 'tool-call' || !isHitlToolName(p.toolName) || !p.toolCallId) continue
            if (rejected.has(p.toolCallId)) return null
            return { toolCallId: p.toolCallId, toolName: canonicalHitlName(p.toolName), input: p.input }
        }
    }
    return null
}

// An invalid call is one the tool never ran: the model gets the validation error back and must be
// given the next step to fix it, instead of ending the turn on a question nobody was asked.
type StepLike = { text?: string; toolCalls?: ReadonlyArray<{ toolName: string; toolCallId?: string; invalid?: boolean }>; content?: ReadonlyArray<{ type: string; toolCallId?: string }> }

// A HITL call that threw (request_spend when the hub cannot price it) delivered no card either: the model has to read the error and go on
// rather than end its turn on nothing.
export function lastStepHasHitlCall(steps: ReadonlyArray<StepLike>): boolean {
    const last = steps[steps.length - 1]
    const failed = new Set((last?.content ?? []).filter(part => part.type === 'tool-error').map(part => part.toolCallId))
    return !!last?.toolCalls?.some(c => !c.invalid && !(c.toolCallId && failed.has(c.toolCallId)) && isHitlToolName(c.toolName))
}

// A card sent with no message around it: the model drafted its explanation in its thinking and went
// straight to the call, so the user sees a question about a summary they never got.
export function hitlStepLacksMessage(steps: ReadonlyArray<StepLike>): boolean {
    return lastStepHasHitlCall(steps) && !(steps[steps.length - 1]?.text ?? '').trim()
}

// The turn ends on the card once it has its message. A card without one buys the model exactly one
// more step to write it, and the turn ends after that step whatever it holds. CLI providers run
// their whole turn as one step, so for them the first HITL step is always the last.
export function hitlTurnIsOver(steps: ReadonlyArray<StepLike>, cli: boolean): boolean {
    if (lastStepHasHitlCall(steps.slice(0, -1))) return true
    return lastStepHasHitlCall(steps) && (cli || !hitlStepLacksMessage(steps))
}

// A model that writes its message first is left to judge whether it did: the card may have come
// after a message, or after nothing.
export const HITL_ACK = {
    status: 'delivered',
    instruction: 'Delivered to the user. Call no other tool. If you wrote nothing to the user before this call, they are looking at a bare card: write now, as your normal message, what you found, why you ask, and in full what the question is about, then end your turn. The card shows below that message, so point to it as the card below, never above. If you already did, end your turn now. The user will reply in the chat and you will continue from their reply.',
} as const

// A model that calls first is told, not asked: a Claude's note before a call comes back as a
// thinking block the chat folds away, so a model that wrote one believes the user has read it and
// ends its turn on a line pointing at the card. The message is expected now, whatever came before.
export const HITL_ACK_CALL_FIRST = {
    status: 'delivered',
    instruction: 'Delivered to the user. Whatever you wrote before this call was at most a note, and a note written before a call is not shown to them: they are looking at the card. Write your message now, as your normal reply: what you found, why you ask, and in full what the card asks about, then end your turn. The card shows below that message, so point to it as the card below, never above. Call no other tool. The user will reply in the chat and you will continue from their reply.',
} as const

export function hitlAck(order: TurnOrder): typeof HITL_ACK | typeof HITL_ACK_CALL_FIRST {
    return order === 'call-first' ? HITL_ACK_CALL_FIRST : HITL_ACK
}

// `refusal` names why the card would be of no use: thrown, so no card shows and the turn goes on.
export function hitlTool<S extends z.ZodTypeAny>(order: TurnOrder, description: string, inputSchema: S, refusal?: (input: z.output<S>) => string | null | Promise<string | null>) {
    return tool({
        description: `${description} ${cardCallTiming(order)}`,
        inputSchema,
        execute: async (input: z.output<S>) => {
            const refused = await refusal?.(input)
            if (refused) throw new Error(refused)
            return hitlAck(order)
        },
    })
}

export function jsonTolerantArray<S extends z.ZodTypeAny>(schema: S) {
    return z.preprocess(decodeJsonString, schema)
}

// Several models serialise an omitted optional field as an explicit `null`, which `.optional()`
// rejects. The whole call would then fail validation and the form would never reach the user.
function nullTolerantOptional<S extends z.ZodTypeAny>(schema: S) {
    return z.preprocess(v => (v === null ? undefined : v), schema.optional())
}

export function approvalSummary(input: Record<string, unknown> | undefined): string {
    const approvals = decodeJsonString(input?.approvals) as Array<{ action?: unknown }> | undefined

    if (Array.isArray(approvals) && approvals.length > 0) {
        const first = String(approvals[0]?.action ?? 'The coworker requests approval')
        return approvals.length > 1 ? `${first} (+${approvals.length - 1} more)` : first
    }

    // Read compatibility for approval calls persisted before the tool accepted batches.
    return String(input?.action ?? 'The coworker requests approval')
}

export function secretSummary(input: Record<string, unknown> | undefined): string {
    const secrets = decodeJsonString(input?.secrets) as Array<{ key?: unknown; label?: unknown }> | undefined

    if (Array.isArray(secrets) && secrets.length > 0) {
        const first = String(secrets[0]?.label ?? secrets[0]?.key ?? 'a credential')
        return secrets.length > 1 ? `Needs ${first} (+${secrets.length - 1} more)` : `Needs ${first}`
    }

    return 'The coworker needs a credential'
}

export function takeoverSummary(input: Record<string, unknown> | undefined): string {
    const reason = typeof input?.reason === 'string' ? input.reason.trim() : ''
    return reason ? `Needs you in the browser: ${reason}` : 'The coworker needs you in the browser'
}

// Nobody watches a delegate.
export function offersTakeover(config: AgentConfig): boolean {
    return config.tools.browser && !config.ephemeral && desktopAvailable()
}

// The rules on options and on what goes in the card live in the `asking_the_user` section of the
// prompt: the description keeps the shape of a call, not the whole doctrine, since it rides along
// on every step.
const askUserDescription = (cards: boolean) =>
    `Ask the user every question you cannot proceed without, in one form, then END YOUR TURN until they reply.${cards ? ' Files they review or choose among go in a card_file call made before this one.' : ''} Options are short buttons, none for a value only the user knows; they can always type their own answer, attach files (they arrive as workspace paths) or skip.`

const questionOption = z.union([
    z.string().min(1),
    z.object({
        label: z.string().min(1),
        description: nullTolerantOptional(z.string().min(1)).describe('Only when the label does not say what picking it implies.'),
    }),
])

// The former name of options, left out of the schema sent: a model that still writes it gets its buttons.
const withOptionsFromSuggestions = (question: unknown) => (isRecord(question) && question.options == null && question.suggestions != null ? { ...question, options: question.suggestions } : question)

export function askUserTool(ctx: RunContext): ToolSet {
    return {
        ask_user: hitlTool(
            ctx.turnOrder,
            askUserDescription(ctx.agent.config.tools.cards),
            z.object({
                questions: jsonTolerantArray(
                    z
                        .array(
                            z.preprocess(
                                withOptionsFromSuggestions,
                                z.object({
                                    question: z.string().min(1).describe('The question alone, one short line.'),
                                    header: nullTolerantOptional(z.string().min(1)).describe('One or two words above it, e.g. "Format".'),
                                    options: nullTolerantOptional(z.array(questionOption).min(2)).describe('Omit for free text. Two or more real answers, six or fewer unless enumerated; never "Other".'),
                                    multiple: nullTolerantOptional(z.boolean()).describe('True when several options may be ticked.'),
                                }),
                            ),
                        )
                        .min(1),
                ).describe('Every question you need answered now.'),
            }),
        ),
    }
}

const APPROVAL_DESCRIPTION = 'Ask for explicit approval before one or more consequential or irreversible actions, then END YOUR TURN until the user decides each one. Every approval needed now goes in one call, without filler. Perform only the approved actions, and never work around a declined one. A standing go-ahead the user gave for this kind of action is that approval: no card for what it covers.'

const approvalItems = jsonTolerantArray(
    z
        .array(
            z.object({
                action: z.string().min(1).describe('One action, in one short line.'),
                detail: nullTolerantOptional(z.string()).describe('Its concrete specifics: a command, a diff, a target.'),
            }),
        )
        .min(1)
        .max(20),
).describe('Every approval needed now.')

// With an approver set, every card goes to that one member, whoever is in the chat: the hub shows it to
// them alone and refuses anyone else's answer. The card names them through `approverId`.
export function requestApprovalTool(ctx: Pick<RunContext, 'turnOrder'> & { agent?: Pick<RunContext['agent'], 'config'> }): ToolSet {
    const approver = ctx.agent?.config.approver ?? null
    if (!approver) return { request_approval: hitlTool(ctx.turnOrder, APPROVAL_DESCRIPTION, z.object({ approvals: approvalItems })) }
    return {
        request_approval: hitlTool(
            ctx.turnOrder,
            `${APPROVAL_DESCRIPTION} Only ${approver.name} answers your approvals, whoever you are talking with: set approverId to "${approver.id}", and say in your message that ${approver.name} has to approve. An approval from anyone else in the chat is not one.`,
            z.object({
                approvals: approvalItems,
                approverId: nullTolerantOptional(z.string()).describe(`Always "${approver.id}" (${approver.name}).`),
            }),
            parsed => (parsed.approverId === approver.id ? null : `Your approvals are answered by ${approver.name} only: call request_approval again with approverId "${approver.id}".`),
        ),
    }
}

// `computer`: the agent has a computer of its own, so a card may offer a site on it beside the app.
export function suggestServiceTool(ctx: Pick<RunContext, 'turnOrder'> & { agent?: Pick<RunContext['agent'], 'config'> }, computer = false): ToolSet {
    const foreman = ctx.agent?.config.kind === 'foreman'
    const service = z.object({
        slug: z.string().min(1).describe('Exact catalog slug.'),
        reason: nullTolerantOptional(z.string().max(300)).describe('Why this app helps, in a few words: the card shows one line.'),
    })
    const withComputer = service.extend({
        computer: nullTolerantOptional(z.object({ site: z.string().min(1).max(60).describe('The site as the user knows it, e.g. "WhatsApp Web", "LinkedIn".') })).describe(
            'Set it on every app that acts in a website the user signs in to with their own account (WhatsApp: "WhatsApp Web", LinkedIn: "LinkedIn", Instagram, Facebook, X), even when they did not ask for your computer: the card then offers that site on your computer beside the app, and the user picks one. Leave it out for an official app reached through its own API (Gmail, Notion, Slack, HubSpot).',
        ),
    })
    const services = jsonTolerantArray(z.array(computer ? withComputer : service).min(1).max(20)).describe('The apps to suggest, each identified by its exact catalog slug.')
    const input = foreman
        ? z.object({
              services,
              agentId: nullTolerantOptional(z.string().min(1)).describe(
                  "The id get_team_status or list_agents gives for the coworker that will use these apps rather than you (WhatsApp Pro, LinkedIn Pro for its outreach): the card connects them to it, a paid app's account picked there, never through attach_connector or open_connector_setup. Leave out the computer field then, and say nothing of your computer: it offers yours, not theirs.",
              ),
          })
        : z.object({ services })
    return {
        suggest_service: hitlTool(
            ctx.turnOrder,
            'Suggest one or more catalog apps for the user to set up, then END YOUR TURN: a setup card per app where they enter keys, sign in (OAuth), pick an account of a paid app, or skip. Use it, never rerun_hub_service_install, for an app that needs credentials or a sign-in, with exact slugs from rerun_hub_service_search; never ask for a secret in the chat. Result first: prepare everything you can without the app and show it, then suggest the app at the step that needs it, naming what it unlocks ("to send these 10 emails"); up front only when the work cannot start without the user\'s own data in it (their inbox, CRM, analytics). When it is not connected or skipped, deliver through the closest thing you have (a mailto: or wa.me link filled in, text to copy, a CSV, a published page) and suggest it again only when a later action needs it.',
            input,
            parsed => {
                const agentId = 'agentId' in parsed && typeof parsed.agentId === 'string' ? parsed.agentId : null
                if (!agentId) return null
                if (!namesACoworker(agentId)) return `"${agentId}" is not a coworker's id: name the coworker by the id get_team_status or list_agents gives (a UUID), not its engine id, and call suggest_service again with it, or leave agentId out for an app of your own.`
                return parsed.services.some(item => 'computer' in item && item.computer) ? 'A card for a coworker (agentId) offers its apps only: call suggest_service again without the computer field, and do not offer your computer in your message.' : null
            },
        ),
    }
}

// The card is read by the hub, which knows a coworker by its row id (what get_team_status, list_agents
// and list_vault give) and checks there that the member in front of it reaches that coworker. An engine
// id would load a card the hub cannot find.
function namesACoworker(agentId: string): boolean {
    return isUuid(agentId)
}

const SECRET_KEY = z.string().regex(/^[A-Z][A-Z0-9_]*$/)

// Only the Chief of Staff's form can send the values to the workspace's Vault: the hub writes them
// there with the rights of the person who typed them, and a coworker never gets to choose that.
const secretVaultSchema = z
    .object({
        entryId: nullTolerantOptional(z.string().min(1)).describe(
            "To replace the keys of a secret or a custom MCP server of the Vault (list_vault), for every coworker holding it. A custom MCP server the machine starts by command gets its key here, even one it does not hold yet, keyed by the variable its package reads (HOSTINGER_API_TOKEN): a separate secret never reaches it, and one of the same name lent to the same coworker is refused, so delete or detach it first. Never an app account's: that is open_vault on its entry, Change credentials. Leave out for a new entry.",
        ),
        name: nullTolerantOptional(z.string().min(1).max(60)).describe('New entry: its name, e.g. "OpenAI key".'),
        agentIds: nullTolerantOptional(jsonTolerantArray(z.array(z.string()).max(50))).describe('New entry: the coworkers to lend it to.'),
        sharedWithAll: nullTolerantOptional(z.boolean()).describe('New entry: true for every coworker (admins only).'),
        mcpServer: nullTolerantOptional(
            z.object({
                url: z.string().url().describe('Its https address.'),
                headers: nullTolerantOptional(
                    jsonTolerantArray(
                        z
                            .array(
                                z.object({
                                    header: z.string().min(1).describe('e.g. Authorization'),
                                    key: SECRET_KEY.describe('The key of secrets that fills it.'),
                                    prefix: nullTolerantOptional(z.string().min(1).max(20)).describe('A word before the value, e.g. Bearer.'),
                                }),
                            )
                            .max(8),
                    ),
                ).describe('The headers that carry a key; a Bearer token is Authorization with prefix Bearer.'),
                params: nullTolerantOptional(
                    jsonTolerantArray(
                        z
                            .array(
                                z.object({
                                    param: z.string().min(1).max(60).describe('e.g. api_key'),
                                    key: SECRET_KEY.describe('The key of secrets that fills it.'),
                                }),
                            )
                            .max(8),
                    ),
                ).describe('Only for a key read in the address: the url stays without it, the Vault adds it.'),
            }),
        ).describe('A new custom MCP server whose key goes in its headers or params.'),
    })
    .describe("Send the values to the workspace's Vault rather than to your own variables.")

// A value no header or param reads would be typed for nothing, and a header or param with no field
// would reach the server empty.
function vaultKeysMatchSecrets(input: { secrets: { key: string }[]; vault?: unknown }): boolean {
    const server = (input.vault as z.infer<typeof secretVaultSchema> | null | undefined)?.mcpServer
    if (!server) return true
    const keys = input.secrets.map(secret => secret.key)
    const filled = [...(server.headers ?? []), ...(server.params ?? [])].map(place => place.key)
    return filled.length > 0 && new Set(filled).size === filled.length && filled.length === keys.length && keys.every(key => filled.includes(key))
}

const FOREMAN_VAULT_SECRET_NOTE =
    "With vault set, the values go to the workspace's Vault instead, with the rights of the person who types them: a new secret (vault.name), a custom MCP server (vault.mcpServer), or the keys of an entry replaced (vault.entryId). That is how a key for the Vault or for coworkers is added."

export function requestSecretTool(ctx: Pick<RunContext, 'turnOrder'> & { agent?: Pick<RunContext['agent'], 'config'> }): ToolSet {
    const foreman = ctx.agent?.config.kind === 'foreman'
    const secretInput = secretInputSchema(foreman)
    return {
        request_secret: hitlTool(
            ctx.turnOrder,
            productText(`Ask the user for one or more credentials (API key, token, password) through a masked form, then END YOUR TURN; never ask for a secret in the chat, and never repeat a value that reaches you anyway. The values go into your coworker variables, never shown to you: you get back the names filled, and reference one as \${KEY} in an MCP server config (headers, url, env, args) or a shell command. For a service of the Rerun catalog, use suggest_service instead. Group every credential of one setup in one call.${foreman ? ` ${FOREMAN_VAULT_SECRET_NOTE}` : ''}`),
            foreman ? secretInput.refine(vaultKeysMatchSecrets, 'vault.mcpServer.headers and vault.mcpServer.params must name every key of secrets, each once, and nothing else.') : secretInput,
        ),
    }
}

function secretInputSchema(foreman: boolean) {
    return z.object({
        secrets: jsonTolerantArray(
            z
                .array(
                    z.object({
                        key: SECRET_KEY.describe('The variable it is stored under, e.g. LINEAR_API_KEY, referenced as ${KEY}.'),
                        label: z.string().min(1).describe('A few words, e.g. "Linear API key".'),
                        help: nullTolerantOptional(z.string().max(300)).describe('One short line on where to find it.'),
                        docsUrl: nullTolerantOptional(z.string().url()).describe('The page where it is created.'),
                    }),
                )
                .min(1)
                .max(8),
        ).describe('Every credential of this setup.'),
        reason: nullTolerantOptional(z.string().max(300)).describe('One short line above the form: what they are for.'),
        ...(foreman ? { vault: nullTolerantOptional(secretVaultSchema) } : {}),
    })
}

// Why the Connect card cannot sign this server in, null when it can.
async function mcpSignInRefusal(name: string, agent: RunContext['agent']): Promise<string | null> {
    const entries = vaultSignInItems(name, agent)
    if (entries.length > 1) return `${entries.length} entries of the workspace's Vault are named "${name}", and the card cannot tell which one to sign in: ask the user to sign in from the Vault (workspace menu, Vault).`
    if (entries.length === 1 && !agent.config.ephemeral) return null
    const elsewhere = vaultServerNote(name, agent) ?? (await catalogAppSignInNote(agent, name))
    if (elsewhere) return elsewhere
    if (agentMcpServers(agent).some(server => server.name === name)) return null
    const exact = vaultSignInServerCalled(name, agent)
    if (exact) return `"${name}" is the name of the entry in the Vault, and the card takes the name of its server: call request_mcp_sign_in again with name "${exact}".`
    if (agent.config.kind === 'foreman') return `No custom MCP server of the Vault that signs in through the browser is named "${name}": pass the \`server\` list_vault gives for the entry. An app of the catalog is connected with suggest_service.`
    return null
}

// Registered alongside mcp_register for an agent that can add MCP servers to itself, and on its own for
// one that was lent a server of the Vault to sign in.
export function mcpSignInTool(ctx: Pick<RunContext, 'turnOrder' | 'agent'>): ToolSet {
    return {
        request_mcp_sign_in: hitlTool(
            ctx.turnOrder,
            "Ask the user to sign in to a custom MCP server that requires sign-in, yours or one of the workspace's Vault, then END YOUR TURN. The user gets a card with a Connect button that runs the OAuth sign-in in a popup; you never see a token. Do not explain the sign-in steps, the card does. Its tools load once connected.",
            z.object({
                name: z.string().min(1).describe(ctx.agent.config.kind === 'foreman' ? 'The exact name of the server: the `server` list_vault gives for the entry.' : 'The exact name of the server.'),
                reason: nullTolerantOptional(z.string().max(300)).describe('One short line shown on the card telling the user what signing in unlocks.'),
            }),
            ({ name }) => mcpSignInRefusal(name, ctx.agent),
        ),
    }
}

export const REQUEST_FEATURE_DESCRIPTION =
    "Draft a request for the Rerun team, then END YOUR TURN: a feature Rerun lacks, an improvement to something it already does, or a bug of Rerun itself (a Rerun screen, button or tool that misbehaves, not the user's data, a third-party app or a mistake of yours). The user gets a card with your draft and sends it, edits it first, or skips it: nothing leaves before they click, and the team receives it with their account and a copy of this conversation. Until their reply says it was sent, the team has nothing: never tell the user it was sent or reported before that. Only once you are sure Rerun cannot do it today: look it up in the Rerun documentation (rerun_hub_search_docs or search_docs, whichever you have), then say in your message what is possible today, if anything, and that you drafted a request they can send. Never for a plain question, for something you can do yourself, or for what a catalog app or a setting already covers as the user asked for it; when they asked for Rerun to do it itself and only an app gets close, name that app as the workaround. Offer it once per request: when the user sent it, skipped it, or wrote about something else instead, do not offer the same request again in this conversation unless they ask for it. When they sent it, say so in one line and go on with what can be done meanwhile."

export function requestFeatureTool(ctx: Pick<RunContext, 'turnOrder'>): ToolSet {
    return {
        request_feature: hitlTool(
            ctx.turnOrder,
            REQUEST_FEATURE_DESCRIPTION,
            z.object({
                kind: z.enum(['feature', 'bug', 'improvement']).describe('feature: something Rerun cannot do at all. improvement: something it does, done better. bug: something of Rerun that does not work as it should.'),
                title: z.string().min(1).max(120).describe('The request in a few words, as the team would title it: "Generate videos directly in the chat", "Export CSV does nothing on the Leads table". In the language the user writes in.'),
                description: z.string().min(1).max(2000).describe('Two to four sentences the team can act on, in the language the user writes in: what the user wanted to do and why, or for a bug what they did, what happened and what they expected. No greeting, no mention of yourself.'),
                workaround: nullTolerantOptional(z.string().max(300)).describe('What the user can already do today to get close, in one sentence, when there is a way. Leave the field out when there is none, never write that there is none.'),
            }),
        ),
    }
}

export const REQUEST_COMPUTER_LINK_DESCRIPTION =
    'Ask the user to link their own computer to the workspace, then END YOUR TURN; none is linked yet. The card links the computer they read it on from the Rerun desktop app in one click, or offers to install the app. Only when the work truly needs their computer (files or a program that live there), never for what your own tools do, and never send them to the settings instead. Offer it once per conversation and go on without it if they skip; once linked, work through your remote_ tools, each new program asking their approval.'

export function requestComputerLinkTool(ctx: Pick<RunContext, 'turnOrder'>): ToolSet {
    return {
        request_computer_link: hitlTool(
            ctx.turnOrder,
            REQUEST_COMPUTER_LINK_DESCRIPTION,
            z.object({
                reason: z.string().min(1).max(300).describe('What you need their computer for, in one or two sentences in the language the user writes in: "I need your computer to read the project folder and run the build there." Shown on the card.'),
            }),
        ),
    }
}

export function requestTakeoverTool(ctx: Pick<RunContext, 'turnOrder'>): ToolSet {
    return {
        request_takeover: hitlTool(
            ctx.turnOrder,
            'Hand your browser to the user so they do by hand what you cannot: sign in to an account, pass a captcha or a bot check, approve a device prompt. Then END YOUR TURN. The user sees your browser window on this URL, acts in it, and confirms when they are done; cookies and the signed-in session stay in your browser profile; when you get it back, the answer says whether its window is still open on your screen or closed. Use it only when a page you need is blocked behind something a person can clear, never to ask them to browse in your place.',
            z.object({
                url: publicHttpUrl.describe('The page to open for the user, usually the one that blocked you or its sign-in page.'),
                reason: z.string().min(1).max(200).describe('One short line telling the user what to do there, e.g. "Sign in to LinkedIn" or "Pass the Cloudflare check". Shown as the title of the card.'),
            }),
        ),
    }
}
