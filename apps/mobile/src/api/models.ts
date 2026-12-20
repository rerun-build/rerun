import { mobileApi, planRings, type AgentModels, type ModelChoice, type ModelPinInput, type Provider, type SetAgentModelInput } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'
import type { Model, ModelProvider } from '@/types/model'

export async function fetchAgentModels(caller: Caller, agentId: string): Promise<AgentModels> {
    return hub(mobileApi.getAgentModels, { ...caller, params: { id: agentId } })
}

export async function setAgentModel(caller: Caller, agentId: string, choice: SetAgentModelInput): Promise<void> {
    await hub(mobileApi.setAgentModel, { ...caller, params: { id: agentId }, body: choice })
}

// Smart routing keeps the coworker's model as the fallback of each conversation no route fits.
export async function setAgentSmartRouting(caller: Caller, agentId: string, on: boolean): Promise<void> {
    await hub(mobileApi.setAgentSmartRouting, { ...caller, params: { id: agentId }, body: { on } })
}

// The caller's own pins, for every picker of the workspace: answers the whole list once saved.
export async function setModelPin(caller: Caller, input: ModelPinInput): Promise<ModelChoice[]> {
    return (await hub(mobileApi.setModelPin, { ...caller, body: input })).pins
}

// The mark a connection's provider shows under: eleven logos cover every provider the engine runs.
export function logoOf(provider: Provider): ModelProvider {
    if (provider === 'grok') return 'grok'
    if (provider === 'kimi') return 'kimi'
    if (provider === 'antigravity') return 'antigravity'
    if (provider === 'azure') return 'azure'
    if (provider === 'microsoft') return 'microsoft'
    if (provider === 'custom') return 'custom'
    if (provider === 'rerun' || provider === 'openrouter') return 'rerun'
    if (provider === 'anthropic' || provider === 'claude') return 'claude'
    if (provider === 'openai' || provider === 'codex') return 'codex'
    if (provider === 'opencode') return 'opencode'
    return 'google'
}

// The model a coworker runs today, as the chip names it. A connection this build is not sent (or one
// removed since) still names its model, under the server mark of an endpoint the app cannot tell.
export function runningModel(models: AgentModels | null): Model | undefined {
    const running = models?.resolved ?? models?.boxDefault
    if (!models || !running?.model) return undefined
    const group = models.groups.find(entry => entry.connectionId === running.connectionId)
    const model = group?.models.find(entry => entry.id === running.model)
    const usage = group ? planRings(group.planWindows ?? []) : null
    return { id: running.model, label: model?.label ?? running.model, provider: group ? logoOf(group.provider) : 'custom', ...(usage ? { usage } : {}) }
}

// The running model as the chat and the details name it: "Default (X)" while the coworker follows the
// workspace, "Smart routing" while each conversation picks its own. With no route left to pick, every
// conversation runs on the coworker's model, and the chip names it.
export function modelChip(models: AgentModels | null, defaultLabel: (model: string) => string, smartRoutingLabel?: string): Model | undefined {
    const chip = runningModel(models)
    if (chip && models?.smartRouting?.on && models.smartRouting.available && smartRoutingLabel) return { ...chip, label: smartRoutingLabel }
    return chip && !models?.pinned ? { ...chip, label: defaultLabel(chip.label) } : chip
}
