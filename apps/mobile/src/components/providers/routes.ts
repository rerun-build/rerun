import type { AddableProvider, AiConnectionsView } from '@rerun/contracts'
import { router, type Href } from 'expo-router'

// `reconnect` signs an existing connection in again instead of adding one.
export function connectHref(provider: AddableProvider, reconnectId?: string): Href {
    return { pathname: '/providers/connect/[provider]', params: reconnectId ? { provider, reconnect: reconnectId } : { provider } }
}

// Opens the page of a Google API key, or nothing where this workspace cannot add one. `replace` from the
// sign-in of the plan it is chosen over, which the saved key must not come back to.
export function googleKeyAction(view: AiConnectionsView | null, go: 'push' | 'replace' = 'push'): (() => void) | undefined {
    if (!view?.addable.some(entry => entry.provider === 'google')) return undefined
    return () => router[go](connectHref('google'))
}

// A screen reached by a link has nothing under it to go back to.
export function leave() {
    if (router.canGoBack()) router.back()
    else router.replace('/')
}

// OpenCode is sold as a plan but connected with a key: only Claude, ChatGPT, Grok, Google AI, Kimi and
// Microsoft 365 Copilot sign in again, every other provider gets a new key pasted over the one turned away.
export function signsIn(provider: string): boolean {
    return provider === 'claude' || provider === 'codex' || provider === 'grok' || provider === 'antigravity' || provider === 'kimi' || provider === 'microsoft'
}
