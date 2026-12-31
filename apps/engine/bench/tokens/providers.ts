// The providers the bench runs on. `custom` is the connection a customer gives an address to: the same
// models as OpenRouter's, over the plain OpenAI chat format, with none of the cache markers the
// `openrouter` connection adds.
export type Provider = 'openrouter' | 'custom' | 'claude' | 'codex' | 'opencode'

export const DEFAULT_MODELS: Record<Provider, string> = {
    openrouter: 'anthropic/claude-haiku-5.5',
    custom: 'openai/gpt-6-luna',
    claude: 'claude-sonnet-5-5',
    codex: 'gpt-5.6-terra',
    opencode: 'go/gpt-6-luna',
}

// OpenRouter bills each request, and the fetch spy reads what. The others are subscriptions (two CLIs and
// OpenCode Go): their calls are read back from the steps the engine recorded, at their full-price equivalent.
export const isBilled = (provider: string): boolean => provider === 'openrouter' || provider === 'custom'
