import { effortRefusal, reasoningEffortSchema, type Provider, type ReasoningEffort } from '@rerun/contracts'
import { connectionsOfProvider } from '../../connections/resolve.js'
import type { RunContext } from '../../runtime/context.js'

export type PinnedModel = { connectionId: string | null; provider: Provider | null; model: string | null }

// The triple an automation the agent writes for itself is stored under. Nothing named stores nothing,
// so the automation follows the agent: freezing the running model instead kept every task written
// during a run on Rerun credit billing Rerun after the workspace plugged in its own subscription.
//
// A pin carries its connection, because that is the one key `automationModel` reads at run time: a
// bare provider next to a model resolves against the agent's own connection and is dropped in
// silence. A provider nobody plugged in is refused here rather than stored and fallen back from.
// The agent's own pair, never the one of the current run: a backup's provider does not go with its connection.
export async function pinnedModel(ctx: Pick<RunContext, 'agent'>, provider: Provider | undefined, model: string | undefined): Promise<PinnedModel | { refusal: string }> {
    if (!model) return { connectionId: null, provider: null, model: null }
    const own = ctx.agent.resolved
    if (!provider || provider === own.provider) return { connectionId: own.connection?.id ?? null, provider: own.provider, model }
    const match = (await connectionsOfProvider(provider))[0]
    if (!match) return { refusal: `No ${provider} connection is plugged into this box, so a task pinned to ${model} would fall back to your own model. Leave provider and model out so it follows you, or ask the user to connect ${provider} first.` }
    return { connectionId: match.id, provider, model }
}

export const AUTOMATION_EFFORT_INPUT = reasoningEffortSchema.nullable().optional().describe('How long the model thinks on its runs. Only if the user asks for a level: left out, nothing changes; null takes it off.')

type ModelTarget = { provider: Provider | null; model: string | null }

// Checked against the model the automation will run: the one the call pins, else its own, else its
// coworker's, never the one of the current run, which may be a backup.
export function automationEffortRefusal(ctx: Pick<RunContext, 'agent'>, effort: ReasoningEffort | null | undefined, pin: Partial<ModelTarget>, current?: ModelTarget): string | null {
    if (!effort) return null
    const { provider, model } = [pin, current].find(target => target?.model) ?? ctx.agent.resolved
    const refusal = model ? effortRefusal(provider, model, effort) : null
    return refusal && `${refusal} Nothing changed.`
}

// What the answer says of the effort saved, when the call named one.
export function savedEffortText(asked: ReasoningEffort | null | undefined, saved: { effort: ReasoningEffort | null }): string {
    if (asked === undefined) return ''
    return saved.effort ? `effort ${saved.effort}` : 'no effort of its own'
}

export const PROVIDER_WITHOUT_MODEL = 'provider only goes with a model; nothing changed.'
