import type { Provider } from '@rerun/contracts'

// Billed flat by their provider: Claude, ChatGPT, SuperGrok, Google AI, Kimi Code and Microsoft 365 Copilot subscriptions.
export type SubscriptionProvider = Extract<Provider, 'claude' | 'codex' | 'grok' | 'antigravity' | 'kimi' | 'microsoft'>

export const SUBSCRIPTION_PROVIDERS: SubscriptionProvider[] = ['claude', 'codex', 'grok', 'antigravity', 'kimi', 'microsoft']

export function isSubscriptionProvider(provider: string | null | undefined): provider is SubscriptionProvider {
    return SUBSCRIPTION_PROVIDERS.some(subscription => subscription === provider)
}
