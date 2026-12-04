import { useNotificationsStore } from '@/stores/notifications.store'

import { openConversationFromNotification } from './open-conversation'
import type { RunAlertFiring } from './run-alerts'

// An alert that went off opens what it is about: the last failure or the oldest request, else its rule.
export function openRunAlert(firing: RunAlertFiring): void {
    if (firing.conversation) void openConversationFromNotification({ agentId: firing.conversation.agentId, engineAgentId: null, engineSessionId: firing.conversation.engineSessionId, engineRunId: null, scriptSlug: null })
    else useNotificationsStore.getState().openAlerts(firing.alertId)
}
