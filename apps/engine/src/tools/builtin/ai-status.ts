import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { PROVIDER_LABELS, RERUN_CONNECTION_ID, creditsFromMicros, errorMessage, type HubRerunCredit, type Provider } from '@rerun/contracts'
import { isUsable } from '../../agents/availability.js'
import { answeringModel } from '../../agents/rerun-upstream.js'
import { readBoxDefault } from '../../connections/default.js'
import { toSummary } from '../../connections/loader.js'
import { liveOpencodeProviderModels } from '../../connections/opencode-catalog.js'
import { isPlanLimitLatched } from '../../connections/plan-limits.js'
import { awaitPendingPlanLimits, refreshStalePlanLimits } from '../../connections/plan-limit-readers.js'
import { listConnections } from '../../connections/registry.js'
import type { LoadedConnection } from '../../connections/types.js'
import type { RunContext } from '../../runtime/context.js'
import { ACCOUNT_HUB_TIMEOUT_MS, callHub } from '../../runtime/hub.js'
import { boxHasCredits, productName, productText } from '../../brand/brand.js'

const SUBSCRIPTION_PROVIDERS: ReadonlySet<Provider> = new Set(['claude', 'codex', 'opencode', 'grok', 'antigravity', 'kimi'])

function billing(provider: Provider): 'rerun_credit' | 'included' | 'subscription' | 'api_key' {
    if (provider === 'rerun') return boxHasCredits() ? 'rerun_credit' : 'included'
    return SUBSCRIPTION_PROVIDERS.has(provider) ? 'subscription' : 'api_key'
}

const providerLabel = (provider: Provider): string => (provider === 'rerun' ? productName() : PROVIDER_LABELS[provider])

// The keyless connection is named by the product; every other one by the person who added it.
const connectionName = (connection: LoadedConnection): string => (connection.id === RERUN_CONNECTION_ID ? productName() : connection.config.name)

// OpenCode publishes models after a connection was set up, and they arrive switched off: without them
// a coworker would read the list it was set up with as the whole catalog. Only a live reading knows.
function availableButOff(connection: LoadedConnection): string[] | undefined {
    if (connection.config.provider !== 'opencode') return undefined
    const live = liveOpencodeProviderModels()
    if (!live) return undefined
    const on = new Set([...connection.config.models, ...connection.config.extraModels])
    return live.filter(model => !on.has(model.id)).map(model => model.id)
}

function describeConnection(connection: LoadedConnection) {
    const summary = toSummary(connection)
    const off = availableButOff(connection)
    return {
        id: connection.id,
        name: connectionName(connection),
        provider: providerLabel(connection.config.provider),
        billing: billing(connection.config.provider),
        connected: summary.connected,
        credentialRejected: summary.credentialRejected,
        ...(summary.planEnded ? { planEnded: true } : {}),
        models: [...new Set([...connection.config.models, ...connection.config.extraModels])].filter(model => isUsable(connection, model)),
        ...(off ? { availableButOff: off } : {}),
        planLimits: summary.planLimits ? { windows: summary.planLimits.windows, readAt: summary.planLimits.capturedAt } : null,
        limitReached: isPlanLimitLatched(connection.id),
    }
}

// The credit lives on the hub: a hub that does not answer leaves it out rather than failing the read.
async function readRerunCredit(ctx: RunContext) {
    try {
        const { credit } = (await callHub(ctx.agent, 'rerun_credit', {})) as { credit?: HubRerunCredit | null }
        if (!credit) return null
        return {
            remainingCredits: creditsFromMicros(credit.remainingMicros),
            usedCredits: creditsFromMicros(credit.usedMicros),
            totalCredits: creditsFromMicros(credit.totalMicros),
            paused: credit.paused,
            resetsAt: credit.resetsAt,
        }
    } catch {
        return null
    }
}

export const SET_OWN_MODEL_TOOL = 'set_own_model'

// The person this chat turn is from, writing to the agent themselves: never a routine, a coworker's
// call, a check-in, or a message the Chief of Staff relayed in their name.
function asksForItself(ctx: Pick<RunContext, 'author' | 'called' | 'calledBy' | 'readOnly'>): boolean {
    return Boolean(ctx.author) && ctx.author?.via !== 'foreman' && !ctx.called && !ctx.calledBy && !ctx.readOnly
}

// The hub saves the model as the picker does, with the right of the person behind the turn, and answers
// a model the workspace cannot run with the list of what it can.
function setOwnModelTool(ctx: RunContext): ToolSet {
    return {
        [SET_OWN_MODEL_TOOL]: tool({
            description:
                'Switch the model you run on, when the user asks you to in this conversation (e.g. "switch to Gemini 4 Neon"). It becomes your model in every conversation, the same change as the model picker, and the next message runs on it; this reply ends on the current one. Pass a model from the `models` of ai_status, and connectionId when several connections serve it. A model the workspace does not run is refused with the list of the ones it does, and nothing changes: tell the user and name them. Only when the user asked for it themselves, never on your own initiative.',
            inputSchema: z.object({
                model: z.string().describe("Model id, as ai_status lists it, e.g. 'gemini-4-neon'"),
                connectionId: z.string().optional().describe('Id of the connection that serves it, from ai_status. Needed only when several connections serve the model.'),
            }),
            execute: async ({ model, connectionId }) => {
                try {
                    return await callHub(ctx.agent, SET_OWN_MODEL_TOOL, { model, ...(connectionId ? { connectionId } : {}) }, ACCOUNT_HUB_TIMEOUT_MS)
                } catch (err) {
                    return { error: `Your model was not changed: ${errorMessage(err)}` }
                }
            },
        }),
    }
}

const aiStatusDescription = (credits: boolean): string =>
    `See which AI you run on right now (connection, provider, model), the default of the workspace, every AI provider connected to it, and what is left on each: ${credits ? 'the Rerun credit, and ' : ''}for a Claude, Codex, OpenCode or Grok subscription the percentage used of each limit window with when it resets. Call it when the user asks which AI or model you use, what they can switch to, how much ${credits ? 'credit or ' : ''}quota is left, or why you stopped on a limit. API keys carry no quota here, only whether they work. A subscription with no reading yet has planLimits null: say it is unknown, never guess a figure. \`models\` are the models switched on; an OpenCode connection also lists in availableButOff the models its provider serves today that are switched off, which the user switches on in AI providers, on the page of the connection. The model list follows the provider on its own: nothing has to be reconnected.${credits ? ' State the credit in credits, never in dollars.' : ''}`

export function aiStatusTools(ctx: RunContext): ToolSet {
    return {
        ...(asksForItself(ctx) ? setOwnModelTool(ctx) : {}),
        ai_status: tool({
            description:
                productText(aiStatusDescription(boxHasCredits()) + (asksForItself(ctx) ? ` When the user asks to switch model, call ${SET_OWN_MODEL_TOOL} yourself.` : ' To switch model, the user picks it in the model picker of the chat.')),
            inputSchema: z.object({}),
            execute: async () => {
                const connections = await listConnections()
                // Deliberately before the wait, like the panel's fresh list: the question is about
                // the quota, so the coworker waits (capped) for the reading it starts here.
                refreshStalePlanLimits(connections)
                const [, boxDefault, rerunCredit, answering] = await Promise.all([awaitPendingPlanLimits(connections), readBoxDefault(), boxHasCredits() ? readRerunCredit(ctx) : null, answeringModel(ctx.provider, ctx.model)])
                const current = ctx.agent.resolved.connection
                return {
                    current: {
                        connectionId: current?.id ?? null,
                        connectionName: current ? connectionName(current) : null,
                        provider: providerLabel(ctx.provider),
                        model: ctx.model,
                        ...(answering !== ctx.model ? { answeringModel: answering } : {}),
                    },
                    workspaceDefault: boxDefault,
                    connections: connections.map(describeConnection),
                    ...(boxHasCredits() ? { rerunCredit } : {}),
                }
            },
        }),
    }
}
