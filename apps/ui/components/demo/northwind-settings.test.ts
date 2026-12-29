import { describe, expect, it } from 'vitest'

import { getSecurityAction } from '@/app/api/_actions/two-step.actions'
import { getPublishSettingsAction, updatePublishPolicyAction } from '@/app/api/_actions/publish.actions'
import { getWorkspaceDeletionStatusAction, updateWorkspaceAction } from '@/app/api/_actions/workspace.actions'
import { createApiKeyAction, listApiKeysAction, revokeApiKeyAction } from '@/app/api/_actions/api-keys.actions'
import { createWebhookAction, deleteWebhookAction, getWebhookAction, listWebhooksAction, redeliverWebhookAction, rotateWebhookSecretAction, sendTestWebhookAction, setWebhookEnabledAction, updateWebhookAction } from '@/app/api/_actions/webhooks.actions'
import { loadAiDataAction, loadOffRegionAction, saveAiDataAction } from '@/app/api/_actions/ai-data.actions'
import { loadRunAlertsAction, saveRunAlertsAction } from '@/app/api/_actions/run-alerts.actions'
import { readMachineStorageAction } from '@/app/api/_actions/storage.actions'
import { readWorkspaceAuditAction } from '@/app/api/_actions/audit.actions'
import { creditSoldAppsAction } from '@/app/api/_actions/vault.actions'

import { NORTHWIND_BACKEND } from './northwind-backend'

type Action = (...args: never[]) => Promise<unknown>

// What each place of the demo reads as it opens. An action the demo does not answer gets `null`, and the
// page that reads `.ok` on it takes the whole demo down (RER-1820).
const READ_ON_OPEN: Record<string, Action[]> = {
    general: [getPublishSettingsAction, getWorkspaceDeletionStatusAction],
    privacy: [loadAiDataAction, loadOffRegionAction],
    storage: [readMachineStorageAction],
    api_keys: [listApiKeysAction],
    webhooks: [listWebhooksAction],
    'webhook detail': [getWebhookAction],
    alerts: [loadRunAlertsAction],
    audit_log: [readWorkspaceAuditAction],
    security: [getSecurityAction],
    'workspace menu': [creditSoldAppsAction],
}

// What a visitor can click on those places: each write answers that it went through.
const WRITES: Record<string, Action[]> = {
    general: [updateWorkspaceAction, updatePublishPolicyAction],
    privacy: [saveAiDataAction],
    alerts: [saveRunAlertsAction],
    api_keys: [createApiKeyAction, revokeApiKeyAction],
    webhooks: [createWebhookAction, updateWebhookAction, setWebhookEnabledAction, deleteWebhookAction, rotateWebhookSecretAction, sendTestWebhookAction, redeliverWebhookAction],
}

const DAY_MS = 86_400_000
const range = { from: new Date(Date.now() - 30 * DAY_MS).toISOString(), to: new Date().toISOString() }

async function expectAnswered(actions: Action[]) {
    for (const action of actions) {
        const answer = NORTHWIND_BACKEND.actions.find(([answered]) => answered === action)?.[1]
        expect(answer, action.name).toBeDefined()
        const value = await answer!(range)
        expect(value, action.name).not.toBeNull()
        expect(value, action.name).not.toMatchObject({ ok: false })
    }
}

describe('the settings of the Northwind demo', () => {
    it.each(Object.entries(READ_ON_OPEN))('answers what %s reads as it opens', async (_place, actions) => expectAnswered(actions))
    it.each(Object.entries(WRITES))('answers what %s writes', async (_place, actions) => expectAnswered(actions))
})
