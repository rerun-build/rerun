import { systemActionOf, type SystemDestination, type SystemMessageAction } from '@rerun/contracts'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'

const OPENERS: Record<SystemDestination, (action: SystemMessageAction) => void> = {
    ai_providers: () => router.push('/providers'),
    vault: () => router.push('/vault'),
    billing: () => router.push('/settings/subscription'),
    whats_new: () => router.push({ pathname: '/whats-new', params: { all: '1' } }),
    link: ({ url }) => url && void WebBrowser.openBrowserAsync(url),
}

/** Opens what the button of a message is about, once the inbox above the Home has closed. */
export function openSystemDestination(action: SystemMessageAction | null): void {
    const known = systemActionOf(action)
    if (known) OPENERS[known.destination](known)
}
