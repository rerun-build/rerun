import { agentConfigSchema } from '@rerun/contracts'

import { buildSystemPrompt as buildSystemPromptBlocks, systemPromptText } from '../systemPrompt.js'
import type { LoadedAgent } from '../types.js'

// The coworker the system prompt tests build a prompt for. Imported after the test has set
// RERUN_DATA_DIR and its mocks, since the prompt reads both.

export const promptAgent: LoadedAgent = {
    id: 'prompt-agent',
    config: agentConfigSchema.parse({ name: 'Prompt test', provider: 'rerun', tools: { memory: false, db: false, schedule: false } }),
    soul: 'You are a test agent.',
    install: '',
    env: {},
    resolved: { connection: null, provider: 'rerun', model: 'rerun-max' },
}

export function agentWith(tools: Record<string, boolean>): LoadedAgent {
    return { ...promptAgent, config: agentConfigSchema.parse({ name: 'Prompt test', provider: 'rerun', tools }) }
}

// The prompt as the model reads it, both blocks joined.
export const buildSystemPrompt = async (...args: Parameters<typeof buildSystemPromptBlocks>) => systemPromptText(await buildSystemPromptBlocks(...args))
