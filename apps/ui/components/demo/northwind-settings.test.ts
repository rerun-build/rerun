import { DAY_MS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { setAgentApproverAction } from '@/app/api/_actions/approver.actions'
import { updateBrowserAllowedSitesAction, updateBrowserSettingAction } from '@/app/api/_actions/browser-sites.actions'
import { applyCapabilityPresetAction, updateSkillWritingAction } from '@/app/api/_actions/capability-presets.actions'
import { saveAddonAction } from '@/app/api/_actions/addons.actions'
import { saveWorkspaceInboundMailAction } from '@/app/api/_actions/coworker-email.actions'
import { getSecurityAction } from '@/app/api/_actions/two-step.actions'
import { getPublishSettingsAction, updatePublishPolicyAction } from '@/app/api/_actions/publish.actions'
import { getWorkspaceDeletionStatusAction, updateWorkspaceAction } from '@/app/api/_actions/workspace.actions'
import { createApiKeyAction, listApiKeysAction, revokeApiKeyAction } from '@/app/api/_actions/api-keys.actions'
import { createWebhookAction, deleteWebhookAction, getWebhookAction, listWebhooksAction, redeliverWebhookAction, rotateWebhookSecretAction, sendTestWebhookAction, setWebhookEnabledAction, updateWebhookAction } from '@/app/api/_actions/webhooks.actions'
import { loadAiDataAction, loadOffRegionAction, saveAiDataAction } from '@/app/api/_actions/ai-data.actions'
import { loadRunAlertsAction, saveRunAlertsAction } from '@/app/api/_actions/run-alerts.actions'
import { readMachineStorageAction } from '@/app/api/_actions/storage.actions'
import { readWorkspaceAuditAction } from '@/app/api/_actions/audit.actions'
import { HUB_READS } from '@/app/api/reads/reads'

import { NORTHWIND_BACKEND } from './northwind-backend'

type Action = (...args: never[]) => Promise<unknown>

const READ_ARGS: Record<string, unknown[]> = {
    threadPage: ['lead', { filter: 'all' }],
    finishedThreads: ['lead', { filter: 'chats', days: 7 }],
    sharedFiles: ['Clients'],
    sharedTableRows: ['leads', { limit: 50, offset: 0 }],
    tableViews: [{ kind: 'shared' }, 'leads'],
    tableGroups: [{ kind: 'shared' }, 'leads', { groupBy: 'stage' }],
}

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
}

// What a visitor can click on those places: each write answers that it went through.
const WRITES: Record<string, Action[]> = {
    'capabilities of a coworker': [updateAgentConfigAction, applyCapabilityPresetAction, updateSkillWritingAction, updateBrowserAllowedSitesAction, updateBrowserSettingAction, setAgentApproverAction],
    general: [updateWorkspaceAction, updatePublishPolicyAction],
    'add-ons': [saveAddonAction, saveWorkspaceInboundMailAction],
    privacy: [saveAiDataAction],
    alerts: [saveRunAlertsAction],
    api_keys: [createApiKeyAction, revokeApiKeyAction],
    webhooks: [createWebhookAction, updateWebhookAction, setWebhookEnabledAction, deleteWebhookAction, rotateWebhookSecretAction, sendTestWebhookAction, redeliverWebhookAction],
}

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

// The settings of a coworker, read through `/api/bootstrap`.
const COWORKER_PARTS = ['agentDetail:lead', 'agentCapabilities:lead', 'agentVariables:lead', 'agentRoutesSupport:lead', 'agentBackupsSupport:lead', 'agentShares', 'memberInstructions']
const ADDON_PARTS = ['addons', 'machineAddons', 'slackChannels', 'teamsChannels', 'teamsSetup']

describe('the settings of the Northwind demo', () => {
    it.each(Object.entries(READ_ON_OPEN))('answers what %s reads as it opens', async (_place, actions) => expectAnswered(actions))
    it.each(Object.entries(WRITES))('answers what %s writes', async (_place, actions) => expectAnswered(actions))

    it.each([
        ['the settings of a coworker', COWORKER_PARTS],
        ['the add-ons', ADDON_PARTS],
    ])('answers what %s read', async (_place, parts) => {
        const url = new URL(`http://demo.test/api/bootstrap?parts=${parts.join(',')}`)
        const answer = (await NORTHWIND_BACKEND.routes['/api/bootstrap']({ url, method: 'GET', params: {}, body: null })) as Response
        const lines = (await answer.text()).trim().split('\n').map(line => JSON.parse(line))
        expect(lines.map(line => line.key)).toEqual(parts)
        expect(lines.filter(line => 'error' in line)).toEqual([])
    })

    it('answers what the card of a coworker and its panels read', async () => {
        const parts = ['agentEmail:lead', 'agentRoutines:lead', 'agentOutcomes:lead', 'agentTriggers:lead', 'agentMemories:lead', 'agentTables:lead', 'agentPublished:lead', 'agentVault:lead', 'threadFolders:lead', 'threadPlaces:lead', 'conversationsDeletable', 'agentArchived:lead', 'workspaceRoutines', 'foremanCheckins']
        const url = new URL(`http://demo.test/api/bootstrap?parts=${parts.join(',')}`)
        const answer = (await NORTHWIND_BACKEND.routes['/api/bootstrap']({ url, method: 'GET', params: {}, body: null })) as Response
        const lines = (await answer.text()).trim().split('\n').map(line => JSON.parse(line))
        expect(lines.map(line => line.key)).toEqual(parts)
        expect(lines.filter(line => 'error' in line)).toEqual([])
        for (const name of Object.keys(HUB_READS)) {
            expect(await NORTHWIND_BACKEND.routes['POST /api/reads']({ url, method: 'POST', params: {}, body: { name, args: READ_ARGS[name] ?? [] } }), name).toHaveProperty('data')
        }
    })
})
