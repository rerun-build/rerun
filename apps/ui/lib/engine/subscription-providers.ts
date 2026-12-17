import type { Provider } from '@rerun/contracts'

// Billed flat by their provider: Claude, ChatGPT, SuperGrok, Google AI and Kimi Code subscriptions.
export type SubscriptionProvider = Extract<Provider, 'claude' | 'codex' | 'grok' | 'antigravity' | 'kimi'>

export const SUBSCRIPTION_PROVIDERS: SubscriptionProvider[] = ['claude', 'codex', 'grok', 'antigravity', 'kimi']

export function isSubscriptionProvider(provider: string | null | undefined): provider is SubscriptionProvider {
    return SUBSCRIPTION_PROVIDERS.some(subscription => subscription === provider)
}
