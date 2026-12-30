'use client'

import { systemActionOf, type SystemDestination, type SystemMessage, type SystemMessageAction } from '@rerun/contracts'

import { useBillingStore } from '@/stores/billing.store'
import { useChangelogStore } from '@/stores/changelog.store'
import { useSystemMessagesStore } from '@/stores/system-messages.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

const OPENERS: Record<SystemDestination, (action: SystemMessageAction) => void> = {
    ai_providers: () => useWorkspaceSettingsStore.getState().openAiProviders('plans'),
    vault: () => useWorkspaceSettingsStore.getState().openVault(),
    billing: () => useBillingStore.getState().openBilling(undefined, 'system_message'),
    whats_new: () => useChangelogStore.getState().openAll(),
    link: ({ url }) => void window.open(url ?? undefined, '_blank', 'noopener,noreferrer'),
}

/** The button of a message: it opens what the message is about, and the message leaves the inbox everywhere. */
export function actOnSystemMessage({ id, action }: SystemMessage): void {
    useSystemMessagesStore.getState().markRead([id])
    const known = systemActionOf(action)
    if (known) OPENERS[known.destination](known)
}
