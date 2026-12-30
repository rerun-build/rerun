// The providers the bench runs on. `custom` is the connection a customer gives an address to: the same
// models as OpenRouter's, over the plain OpenAI chat format, with none of the cache markers the
// `openrouter` connection adds.
export type Provider = 'openrouter' | 'custom' | 'claude' | 'codex'

export const DEFAULT_MODELS: Record<Provider, string> = {
    openrouter: 'anthropic/claude-haiku-5.5',
    custom: 'openai/gpt-6-luna',
    claude: 'claude-sonnet-5-5',
    codex: 'gpt-5.6-terra',
}

// Its requests go through the fetch spy and OpenRouter bills each one. The others are CLIs: their calls
// are read back from the steps the engine recorded, at their full-price equivalent.
export const isBilled = (provider: string): boolean => provider === 'openrouter' || provider === 'custom'
