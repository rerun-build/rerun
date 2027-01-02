import type { Provider } from '@rerun/contracts'
import type { RunTrigger } from '../runtime/context.js'
import { buildPrompt, type SystemPrompt } from './prompt/build.js'
import type { HeldBack, PromptKind } from './prompt/context.js'
import { turnOrder, type TurnOrder } from './turn-order.js'
import type { LoadedAgent } from './types.js'

export { systemPromptText, type SystemPrompt } from './prompt/build.js'
export type { HeldBack } from './prompt/context.js'
export { recallMemories, recallSection } from './prompt/recall.js'
export { currentTimeNote, nowBlock } from './prompt/sections/current-time.js'
export { checkinMemberInstructionsNote } from './prompt/sections/member-instructions.js'
export { calledByBlock, coworkerIntroBlock, memberInstructionsBlock, privateSetupBlock, relayedBlock, skippedAnswersBlock, threadNoteBlock, userBlock, userLanguageBlock } from './prompt/turn-blocks.js'

function promptKind(agent: LoadedAgent, trigger: RunTrigger): PromptKind {
    if (agent.config.kind !== 'foreman') return 'coworker'
    return trigger.source === 'checkin' ? 'checkin' : 'foreman'
}

export async function buildSystemPrompt(
    agent: LoadedAgent,
    trigger: RunTrigger = { source: 'chat' },
    provider: Provider = agent.resolved.provider,
    order: TurnOrder = turnOrder(provider, agent.resolved.model),
    // The tools this run does not send to the model, known once its tools are built.
    heldBack: Promise<HeldBack> = Promise.resolve({}),
): Promise<SystemPrompt> {
    return buildPrompt(promptKind(agent, trigger), { agent, trigger, provider, order, heldBack })
}
