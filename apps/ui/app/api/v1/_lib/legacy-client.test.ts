import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentViewSchema, boardAgentSchema, buildCallEndMessage, buildForkedFromMessage, COWORKER_COLORS, coworkerLookSchema, prependQuote, QUOTE_FROM_USER, serializeServiceSetupResult, type AgentModels, type AgentView, type AiConnectionsView, type BoardAgent, type ConversationMessage } from '@rerun/contracts'
import { z } from 'zod'

import { shippedBeforeAntigravity, shippedBeforeAzure, shippedBeforeGrok, shippedBeforeKimi, shippedBeforeMicrosoft, shippedIosAgentModelsSchema, shippedIosAgentViewSchema, shippedIosConnectionsViewSchema } from '@/test/shipped-ios'
import { agentModelsForClient, agentViewForClient, aiConnectionsForClient, boardAgentsForClient, clientKnowsProvider, clientReadsForemanRuns, messagesForClient } from './legacy-client'

const request = (client?: string) => new Request('https://app.rerun.build/api/v1/agents/a1', { headers: client ? { 'x-rerun-client': client } : {} })

const view: AiConnectionsView = {
    connections: [
        { id: 'rerun', name: 'Rerun', provider: 'rerun', kind: 'included', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: '', extraModels: [], planWindows: [] },
        { id: 'cnx-oc', name: 'OpenCode', provider: 'opencode', kind: 'plan', status: 'connected', credentialOnFile: true, summary: '', isDefault: true, models: [], baseUrl: '', extraModels: [], planWindows: [] },
    ],
    default: { connectionId: 'cnx-oc', model: 'go/deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
    credit: { percent: 0, usedUp: false, backOn: 'next month' },
    addable: [
        { provider: 'claude', kind: 'plan', title: 'Claude', hint: '', suggestedName: 'Claude', guide: null },
        { provider: 'opencode', kind: 'plan', title: 'OpenCode', hint: '', suggestedName: 'OpenCode', guide: null },
    ],
}

const models: AgentModels = {
    groups: [
        { connectionId: 'rerun', label: 'Rerun', provider: 'rerun', models: [{ id: 'rerun-max', label: 'Rerun' }], defaultModel: 'rerun-max' },
        { connectionId: 'cnx-oc', label: 'OpenCode', provider: 'opencode', models: [{ id: 'go/deepseek-v4-pro', label: 'DeepSeek V4 Pro' }], defaultModel: 'go/deepseek-v4-pro' },
    ],
    pinned: null,
    resolved: { connectionId: 'cnx-oc', model: 'go/deepseek-v4-pro' },
    boxDefault: { connectionId: 'cnx-oc', model: 'go/deepseek-v4-pro' },
}

const agentView: AgentView = agentViewSchema.parse({
    agent: { id: 'a1', name: 'Scout', handle: null, description: null, templateId: null, status: 'idle', workspaceId: 7, spaceId: 's1', disabledAt: null, disabledReason: null },
    detail: {
        id: 'engine-a1',
        config: { name: 'Scout', provider: 'opencode', connectionId: 'cnx-oc', model: 'go/glm-5.3' },
        soul: '',
        resolvedConnectionId: 'cnx-oc',
        resolvedProvider: 'opencode',
        resolvedModel: 'go/glm-5.3',
    },
    locked: false,
})

afterEach(() => vi.unstubAllEnvs())

describe('clientKnowsProvider', () => {
    it('trusts only an iOS build at or past the first one that parses OpenCode', () => {
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
        expect(clientKnowsProvider(request('ios/1.4.0 (40)'), 'opencode')).toBe(true)
        expect(clientKnowsProvider(request('ios/1.4.0 (41)'), 'opencode')).toBe(true)
        expect(clientKnowsProvider(request('ios/1.3.0 (39)'), 'opencode')).toBe(false)
        expect(clientKnowsProvider(request(), 'opencode')).toBe(false)
        expect(clientKnowsProvider(request('curl/8'), 'opencode')).toBe(false)
    })

    it('holds each provider to its own first build', () => {
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '52')
        expect(clientKnowsProvider(request('ios/1.4.0 (45)'), 'opencode')).toBe(true)
        expect(clientKnowsProvider(request('ios/1.4.0 (45)'), 'custom')).toBe(false)
        expect(clientKnowsProvider(request('ios/1.5.0 (52)'), 'custom')).toBe(true)
        expect(clientKnowsProvider(request(), 'anthropic')).toBe(true)
    })

    it('trusts no build while the first one is not set', () => {
        expect(clientKnowsProvider(request('ios/9.9.9 (999)'), 'opencode')).toBe(false)
    })

    it('trusts every Android build with OpenCode and custom endpoints: the Android app was born knowing them', () => {
        expect(clientKnowsProvider(request('android/1.0.0 (1)'), 'opencode')).toBe(true)
        expect(clientKnowsProvider(request('android/1.0.0 (1)'), 'custom')).toBe(true)
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '52')
        expect(clientKnowsProvider(request('android/1.0.0 (1)'), 'opencode')).toBe(true)
        expect(clientKnowsProvider(request('android/1.0.0 (1)'), 'custom')).toBe(true)
    })

    it('holds each platform to its own first build of Grok, and none while it is not set', () => {
        expect(clientKnowsProvider(request('ios/9.9.9 (999)'), 'grok')).toBe(false)
        expect(clientKnowsProvider(request('android/9.9.9 (999)'), 'grok')).toBe(false)
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_GROK_BUILD', '25')
        expect(clientKnowsProvider(request('ios/1.6.0 (60)'), 'grok')).toBe(true)
        expect(clientKnowsProvider(request('ios/1.5.9 (59)'), 'grok')).toBe(false)
        expect(clientKnowsProvider(request('android/1.6.0 (25)'), 'grok')).toBe(true)
        expect(clientKnowsProvider(request('android/1.5.9 (24)'), 'grok')).toBe(false)
        expect(clientKnowsProvider(request('android/1.6.0 (60)'), 'opencode')).toBe(true)
        expect(clientKnowsProvider(request(), 'grok')).toBe(false)
    })

    it('reads a header it cannot parse as an old build, whatever platform it names', () => {
        expect(clientKnowsProvider(request('android/1.0.0'), 'opencode')).toBe(false)
        expect(clientKnowsProvider(request('windows/1.0.0 (1)'), 'opencode')).toBe(false)
    })
})

// The point of the filter: what an older build receives parses with the schemas it was built with,
// even with OpenCode as the machine's default and as a coworker's pin.
describe('responses for an older build', () => {
    const old = request('ios/1.3.0 (39)')

    it('parse with the provider list that build knows', () => {
        expect(shippedIosConnectionsViewSchema.safeParse(view).success).toBe(false)
        expect(shippedIosConnectionsViewSchema.safeParse(aiConnectionsForClient(old, view)).success).toBe(true)
        expect(shippedIosAgentModelsSchema.safeParse(models).success).toBe(false)
        expect(shippedIosAgentModelsSchema.safeParse(agentModelsForClient(old, models)).success).toBe(true)
        expect(shippedIosAgentViewSchema.safeParse(agentView).success).toBe(false)
        expect(shippedIosAgentViewSchema.safeParse(agentViewForClient(old, agentView)).success).toBe(true)
    })

    it('reads an OpenCode pin as following the machine, and the resolution as unknown', () => {
        const detail = agentViewForClient(old, agentView).detail!
        expect(detail.config).toMatchObject({ provider: null, model: null })
        expect(detail).toMatchObject({ resolvedProvider: null, resolvedModel: null })
    })

    it('leaves everything else as it was', () => {
        expect(aiConnectionsForClient(old, view).connections.map(c => c.id)).toEqual(['rerun'])
        expect(aiConnectionsForClient(old, view).addable.map(a => a.provider)).toEqual(['claude'])
        expect(agentModelsForClient(old, models).groups.map(g => g.connectionId)).toEqual(['rerun'])
    })

    it('keeps OpenCode for an Android build, with no first build set', () => {
        const android = request('android/1.0.0 (1)')
        expect(aiConnectionsForClient(android, view)).toEqual(view)
        expect(agentModelsForClient(android, models)).toEqual(models)
        expect(agentViewForClient(android, agentView)).toEqual(agentView)
    })

    it('hands a build that knows every provider the response untouched', () => {
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_ANTIGRAVITY_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_KIMI_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_AZURE_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_MICROSOFT_BUILD', '40')
        const current = request('ios/1.4.0 (40)')
        expect(aiConnectionsForClient(current, view)).toBe(view)
        expect(agentModelsForClient(current, models)).toBe(models)
        expect(agentViewForClient(current, agentView)).toBe(agentView)
    })
})

// Grok came after every build in people's hands, Android ones included.
describe('responses for a build from before Grok', () => {
    const grokView: AiConnectionsView = {
        ...view,
        connections: [...view.connections, { id: 'cnx-grok', name: 'Grok', provider: 'grok', kind: 'plan', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: '', extraModels: [], planWindows: [] }],
        addable: [...view.addable, { provider: 'grok', kind: 'plan', title: 'Grok', hint: '', suggestedName: 'Grok', guide: null }],
    }
    const grokModels: AgentModels = { ...models, groups: [...models.groups, { connectionId: 'cnx-grok', label: 'Grok', provider: 'grok', models: [{ id: 'grok-4.6', label: 'Grok 4.6' }], defaultModel: 'grok-4.6' }] }
    const onGrok: AgentView = agentViewSchema.parse({ ...agentView, detail: { ...agentView.detail, config: { name: 'Scout', provider: 'grok', connectionId: 'cnx-grok', model: 'grok-4.6' }, resolvedConnectionId: 'cnx-grok', resolvedProvider: 'grok', resolvedModel: 'grok-4.6' } })

    it.each(['android/1.0.4 (18)', 'ios/1.0.6 (51)', 'ios/1.0.6'])('leaves Grok out for %s, which then parses the answer', client => {
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_GROK_BUILD', '25')
        const req = request(client)
        expect(shippedBeforeGrok.connectionsView.safeParse(grokView).success).toBe(false)
        expect(shippedBeforeGrok.connectionsView.safeParse(aiConnectionsForClient(req, grokView)).success).toBe(true)
        expect(shippedBeforeGrok.agentModels.safeParse(agentModelsForClient(req, grokModels)).success).toBe(true)
        expect(shippedBeforeGrok.agentView.safeParse(onGrok).success).toBe(false)
        expect(shippedBeforeGrok.agentView.safeParse(agentViewForClient(req, onGrok)).success).toBe(true)
        expect(agentViewForClient(req, onGrok).detail).toMatchObject({ resolvedProvider: null, config: { provider: null, model: null } })
    })

    it('hands Grok to the builds that know it, on either platform', () => {
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_GROK_BUILD', '25')
        vi.stubEnv('MOBILE_IOS_ANTIGRAVITY_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_ANTIGRAVITY_BUILD', '25')
        vi.stubEnv('MOBILE_IOS_KIMI_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_KIMI_BUILD', '25')
        vi.stubEnv('MOBILE_IOS_AZURE_BUILD', '60')
        vi.stubEnv('MOBILE_IOS_MICROSOFT_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_AZURE_BUILD', '25')
        vi.stubEnv('MOBILE_ANDROID_MICROSOFT_BUILD', '25')
        expect(aiConnectionsForClient(request('ios/1.6.0 (60)'), grokView)).toBe(grokView)
        expect(aiConnectionsForClient(request('android/1.6.0 (25)'), grokView)).toBe(grokView)
    })
})

// Gemini by the Google AI plan came after every build in people's hands, Android ones included.
describe('responses for a build from before Antigravity', () => {
    const agyView: AiConnectionsView = {
        ...view,
        connections: [...view.connections, { id: 'cnx-agy', name: 'Gemini', provider: 'antigravity', kind: 'plan', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: '', extraModels: [], planWindows: [] }],
        addable: [...view.addable, { provider: 'antigravity', kind: 'plan', title: 'Gemini', hint: '', suggestedName: 'Gemini', guide: null }],
    }
    const agyModels: AgentModels = { ...models, groups: [...models.groups, { connectionId: 'cnx-agy', label: 'Gemini', provider: 'antigravity', models: [{ id: 'agy/gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' }], defaultModel: 'agy/gemini-4-hydrogen' }] }
    const onAgy: AgentView = agentViewSchema.parse({ ...agentView, detail: { ...agentView.detail, config: { name: 'Scout', provider: 'antigravity', connectionId: 'cnx-agy', model: 'agy/gemini-4-hydrogen' }, resolvedConnectionId: 'cnx-agy', resolvedProvider: 'antigravity', resolvedModel: 'agy/gemini-4-hydrogen' } })

    it.each(['android/1.0.9 (45)', 'ios/1.0.9 (84)', 'ios/1.0.6'])('leaves Gemini out for %s, which then parses the answer', client => {
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_GROK_BUILD', '25')
        vi.stubEnv('MOBILE_IOS_ANTIGRAVITY_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_ANTIGRAVITY_BUILD', '50')
        const req = request(client)
        expect(shippedBeforeAntigravity.connectionsView.safeParse(agyView).success).toBe(false)
        expect(shippedBeforeAntigravity.connectionsView.safeParse(aiConnectionsForClient(req, agyView)).success).toBe(true)
        expect(shippedBeforeAntigravity.agentModels.safeParse(agentModelsForClient(req, agyModels)).success).toBe(true)
        expect(shippedBeforeAntigravity.agentView.safeParse(onAgy).success).toBe(false)
        expect(shippedBeforeAntigravity.agentView.safeParse(agentViewForClient(req, onAgy)).success).toBe(true)
        expect(agentViewForClient(req, onAgy).detail).toMatchObject({ resolvedProvider: null, config: { provider: null, model: null } })
    })

    it('hands Gemini to the builds that know it, on either platform', () => {
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_GROK_BUILD', '25')
        vi.stubEnv('MOBILE_IOS_ANTIGRAVITY_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_ANTIGRAVITY_BUILD', '50')
        vi.stubEnv('MOBILE_IOS_KIMI_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_KIMI_BUILD', '50')
        vi.stubEnv('MOBILE_IOS_AZURE_BUILD', '90')
        vi.stubEnv('MOBILE_IOS_MICROSOFT_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_AZURE_BUILD', '50')
        vi.stubEnv('MOBILE_ANDROID_MICROSOFT_BUILD', '50')
        expect(aiConnectionsForClient(request('ios/1.9.0 (90)'), agyView)).toBe(agyView)
        expect(aiConnectionsForClient(request('android/1.9.0 (50)'), agyView)).toBe(agyView)
    })
})

// Kimi by the Kimi Code plan came after every build in people's hands, Android ones included.
describe('responses for a build from before Kimi', () => {
    const kimiView: AiConnectionsView = {
        ...view,
        connections: [...view.connections, { id: 'cnx-kimi', name: 'Kimi', provider: 'kimi', kind: 'plan', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: '', extraModels: [], planWindows: [] }],
        addable: [...view.addable, { provider: 'kimi', kind: 'plan', title: 'Kimi', hint: '', suggestedName: 'Kimi', guide: null }],
    }
    const kimiModels: AgentModels = { ...models, groups: [...models.groups, { connectionId: 'cnx-kimi', label: 'Kimi', provider: 'kimi', models: [{ id: 'kimi/kimi-for-coding', label: 'Kimi K2.8' }], defaultModel: 'kimi/kimi-for-coding' }] }
    const onKimi: AgentView = agentViewSchema.parse({ ...agentView, detail: { ...agentView.detail, config: { name: 'Scout', provider: 'kimi', connectionId: 'cnx-kimi', model: 'kimi/kimi-for-coding' }, resolvedConnectionId: 'cnx-kimi', resolvedProvider: 'kimi', resolvedModel: 'kimi/kimi-for-coding' } })

    it.each(['android/1.1.0 (55)', 'ios/1.1.0 (95)', 'ios/1.0.6'])('leaves Kimi out for %s, which then parses the answer', client => {
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_GROK_BUILD', '25')
        vi.stubEnv('MOBILE_IOS_ANTIGRAVITY_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_ANTIGRAVITY_BUILD', '50')
        vi.stubEnv('MOBILE_IOS_KIMI_BUILD', '100')
        vi.stubEnv('MOBILE_ANDROID_KIMI_BUILD', '60')
        const req = request(client)
        expect(shippedBeforeKimi.connectionsView.safeParse(kimiView).success).toBe(false)
        expect(shippedBeforeKimi.connectionsView.safeParse(aiConnectionsForClient(req, kimiView)).success).toBe(true)
        expect(shippedBeforeKimi.agentModels.safeParse(agentModelsForClient(req, kimiModels)).success).toBe(true)
        expect(shippedBeforeKimi.agentView.safeParse(onKimi).success).toBe(false)
        expect(shippedBeforeKimi.agentView.safeParse(agentViewForClient(req, onKimi)).success).toBe(true)
        expect(agentViewForClient(req, onKimi).detail).toMatchObject({ resolvedProvider: null, config: { provider: null, model: null } })
    })

    it('hands Kimi to the builds that know it, on either platform', () => {
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_GROK_BUILD', '25')
        vi.stubEnv('MOBILE_IOS_ANTIGRAVITY_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_ANTIGRAVITY_BUILD', '50')
        vi.stubEnv('MOBILE_IOS_KIMI_BUILD', '100')
        vi.stubEnv('MOBILE_ANDROID_KIMI_BUILD', '60')
        vi.stubEnv('MOBILE_IOS_AZURE_BUILD', '100')
        vi.stubEnv('MOBILE_ANDROID_AZURE_BUILD', '60')
        vi.stubEnv('MOBILE_IOS_MICROSOFT_BUILD', '100')
        vi.stubEnv('MOBILE_ANDROID_MICROSOFT_BUILD', '60')
        expect(aiConnectionsForClient(request('ios/1.10.0 (100)'), kimiView)).toBe(kimiView)
        expect(aiConnectionsForClient(request('android/1.10.0 (60)'), kimiView)).toBe(kimiView)
    })
})


// Microsoft Azure came after every build in people's hands, Android ones included.
describe('responses for a build from before Microsoft Azure', () => {
    const azureView: AiConnectionsView = {
        ...view,
        connections: [...view.connections, { id: 'cnx-az', name: 'Microsoft Azure', provider: 'azure', kind: 'key', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: 'https://acme.services.ai.azure.com', extraModels: [], planWindows: [] }],
        addable: [...view.addable, { provider: 'azure', kind: 'key', title: 'Microsoft Azure', hint: '', suggestedName: 'Microsoft Azure', guide: null }],
    }
    const azureModels: AgentModels = { ...models, groups: [...models.groups, { connectionId: 'cnx-az', label: 'Microsoft Azure', provider: 'azure', models: [{ id: 'gpt-5.4-mini', label: 'GPT-5.4 mini' }], defaultModel: 'gpt-5.4-mini' }] }
    const onAzure: AgentView = agentViewSchema.parse({ ...agentView, detail: { ...agentView.detail, config: { name: 'Scout', provider: 'azure', connectionId: 'cnx-az', model: 'gpt-5.4-mini' }, resolvedConnectionId: 'cnx-az', resolvedProvider: 'azure', resolvedModel: 'gpt-5.4-mini' } })
    const knowEverythingBefore = () => {
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '40')
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_GROK_BUILD', '25')
        vi.stubEnv('MOBILE_IOS_ANTIGRAVITY_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_ANTIGRAVITY_BUILD', '50')
        vi.stubEnv('MOBILE_IOS_KIMI_BUILD', '100')
        vi.stubEnv('MOBILE_ANDROID_KIMI_BUILD', '60')
    }

    it.each(['android/1.0.9 (55)', 'ios/1.0.9 (95)', 'ios/1.0.6'])('leaves Microsoft Azure out for %s, which then parses the answer', client => {
        knowEverythingBefore()
        vi.stubEnv('MOBILE_IOS_AZURE_BUILD', '100')
        vi.stubEnv('MOBILE_IOS_MICROSOFT_BUILD', '100')
        vi.stubEnv('MOBILE_ANDROID_AZURE_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_MICROSOFT_BUILD', '60')
        const req = request(client)
        expect(shippedBeforeAzure.connectionsView.safeParse(azureView).success).toBe(false)
        expect(shippedBeforeAzure.connectionsView.safeParse(aiConnectionsForClient(req, azureView)).success).toBe(true)
        expect(shippedBeforeAzure.agentModels.safeParse(agentModelsForClient(req, azureModels)).success).toBe(true)
        expect(shippedBeforeAzure.agentView.safeParse(agentViewForClient(req, onAzure)).success).toBe(true)
    })

    it('hands Microsoft Azure to the builds that know it, on either platform', () => {
        knowEverythingBefore()
        vi.stubEnv('MOBILE_IOS_AZURE_BUILD', '100')
        vi.stubEnv('MOBILE_IOS_MICROSOFT_BUILD', '100')
        vi.stubEnv('MOBILE_ANDROID_AZURE_BUILD', '60')
        vi.stubEnv('MOBILE_ANDROID_MICROSOFT_BUILD', '60')
        expect(aiConnectionsForClient(request('ios/1.9.0 (100)'), azureView)).toBe(azureView)
        expect(aiConnectionsForClient(request('android/1.9.0 (60)'), azureView)).toBe(azureView)
    })
})

// Microsoft 365 Copilot came after every build in people's hands, Android ones included.
describe('responses for a build from before Microsoft 365 Copilot', () => {
    const copilotView: AiConnectionsView = {
        ...view,
        connections: [...view.connections, { id: 'cnx-ms', name: 'Microsoft 365 Copilot', provider: 'microsoft', kind: 'plan', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: '', extraModels: [], planWindows: [] }],
        addable: [...view.addable, { provider: 'microsoft', kind: 'plan', title: 'Microsoft 365 Copilot', hint: '', suggestedName: 'Microsoft 365 Copilot', guide: null }],
    }
    const onCopilot: AgentView = agentViewSchema.parse({ ...agentView, detail: { ...agentView.detail, config: { name: 'Scout', provider: 'microsoft', connectionId: 'cnx-ms', model: 'copilot/gpt-5.6-think' }, resolvedConnectionId: 'cnx-ms', resolvedProvider: 'microsoft', resolvedModel: 'copilot/gpt-5.6-think' } })

    it.each(['android/1.1.0 (60)', 'ios/1.1.0 (100)'])('leaves Microsoft 365 Copilot out for %s, which then parses the answer', client => {
        for (const [name, build] of Object.entries({ MOBILE_IOS_OPENCODE_BUILD: '40', MOBILE_IOS_CUSTOM_BUILD: '40', MOBILE_IOS_GROK_BUILD: '60', MOBILE_ANDROID_GROK_BUILD: '25', MOBILE_IOS_ANTIGRAVITY_BUILD: '90', MOBILE_ANDROID_ANTIGRAVITY_BUILD: '50', MOBILE_IOS_KIMI_BUILD: '100', MOBILE_ANDROID_KIMI_BUILD: '60', MOBILE_IOS_AZURE_BUILD: '100', MOBILE_ANDROID_AZURE_BUILD: '60', MOBILE_IOS_MICROSOFT_BUILD: '110', MOBILE_ANDROID_MICROSOFT_BUILD: '70' })) vi.stubEnv(name, build)
        const req = request(client)
        expect(shippedBeforeMicrosoft.connectionsView.safeParse(copilotView).success).toBe(false)
        expect(shippedBeforeMicrosoft.connectionsView.safeParse(aiConnectionsForClient(req, copilotView)).success).toBe(true)
        expect(shippedBeforeMicrosoft.agentView.safeParse(agentViewForClient(req, onCopilot)).success).toBe(true)
    })
})

// Android 26, the Play Store build, offered Custom endpoint with no Base URL field: Connect sent no
// address and the hub answered "Invalid request" every time (RER-1060).
describe('Android builds without the Base URL field', () => {
    const customView: AiConnectionsView = {
        ...view,
        connections: [...view.connections, { id: 'cnx-custom', name: 'Uncensored', provider: 'custom', kind: 'key', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: 'https://llm.example.com/v1', extraModels: [], planWindows: [] }],
        addable: [...view.addable, { provider: 'custom', kind: 'key', title: 'Custom endpoint', hint: '', suggestedName: 'Custom endpoint', guide: null }],
    }

    it.each(['android/1.0.4 (26)', 'android/1.0.4 (30)'])('no longer offers to add one to %s, and still lists the ones already there', client => {
        const answer = aiConnectionsForClient(request(client), customView)
        expect(answer.addable.map(entry => entry.provider)).toEqual(['claude', 'opencode'])
        expect(answer.connections.map(connection => connection.id)).toEqual(['rerun', 'cnx-oc', 'cnx-custom'])
    })

    it('offers it from Android 31, whose form asks for the address', () => {
        expect(aiConnectionsForClient(request('android/1.0.5 (31)'), customView)).toEqual(customView)
    })

    it('leaves the iPhone builds to their own first build', () => {
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '26')
        vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '26')
        expect(aiConnectionsForClient(request('ios/1.0.4 (26)'), customView)).toEqual(customView)
    })
})

// The App Store builds parse OpenCode from build 30: a hub that names no first build hid it from every
// iPhone, the machine's default included (RER-396). Leaves with iOS 29, whose snapshot it reads.
describe('the first iOS build of OpenCode', () => {
    const FIRST_IOS_BUILD = '30'
    const shippedIos = (build: number) => readFileSync(path.resolve(import.meta.dirname, `../../../../../mobile/api-contract/shipped/ios-${build}.json`), 'utf8')
    const goWindows = [
        { name: '5 hours', usedPercent: 0, reset: null },
        { name: 'Week', usedPercent: 100, reset: 'Mon' },
        { name: 'Month', usedPercent: 50, reset: 'Dec 24' },
    ]
    const workspace: AiConnectionsView = {
        ...view,
        connections: [
            view.connections[0],
            { ...view.connections[1], name: 'OpenCode Go', planWindows: goWindows },
            { id: 'cnx-codex', name: 'ChatGPT', provider: 'codex', kind: 'plan', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: '', extraModels: [], planWindows: [] },
            { id: 'cnx-custom', name: 'Ollama', provider: 'custom', kind: 'key', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: 'http://ollama.local/v1', extraModels: [], planWindows: [] },
            { id: 'cnx-grok', name: 'Grok', provider: 'grok', kind: 'plan', status: 'connected', credentialOnFile: true, summary: '', isDefault: false, models: [], baseUrl: '', extraModels: [], planWindows: [] },
        ],
    }
    const iphone = request('ios/1.0.3 (45)')

    it('is known by the oldest iPhone build the hub still serves', () => {
        expect(Number(FIRST_IOS_BUILD)).toBeLessThanOrEqual(37)
        expect(shippedIos(37)).toMatch(/"opencode"/)
    })

    it('hides it from an iPhone while the hub names no first build', () => {
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '54')
        expect(aiConnectionsForClient(iphone, workspace).connections.map(c => c.id)).toEqual(['rerun', 'cnx-codex'])
    })

    it('hands it to an iPhone once the hub names it, with the plan usage of OpenCode Go, and keeps custom endpoints out', () => {
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '54')
        vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', FIRST_IOS_BUILD)
        const answer = aiConnectionsForClient(iphone, workspace)
        expect(answer.connections.map(c => c.id)).toEqual(['rerun', 'cnx-oc', 'cnx-codex'])
        expect(answer.connections.find(c => c.id === answer.default.connectionId)).toMatchObject({ provider: 'opencode', kind: 'plan', planWindows: goWindows })
        expect(agentModelsForClient(iphone, models)).toEqual(models)
        expect(agentViewForClient(iphone, agentView)).toEqual(agentView)
        expect(aiConnectionsForClient(request('ios/1.0.0 (29)'), workspace).connections.map(c => c.id)).toEqual(['rerun', 'cnx-codex'])
    })
})

describe('the builds whose model chip crashes on plan usage', () => {
    const windows = [
        { name: 'Session', usedPercent: 42, reset: 'resets in 2h', kind: 'session' as const },
        { name: 'Weekly', usedPercent: 81, reset: null, kind: 'weekly' as const },
    ]
    const withUsage: AgentModels = {
        ...models,
        groups: [
            { connectionId: 'rerun', label: 'Rerun', provider: 'rerun', models: [{ id: 'rerun-max', label: 'Rerun' }], defaultModel: 'rerun-max', planWindows: [{ name: 'Credit', usedPercent: 10, reset: null }] },
            { connectionId: 'cnx-claude', label: 'Claude', provider: 'claude', models: [{ id: 'opus', label: 'Opus' }], defaultModel: 'opus', planWindows: windows },
        ],
        resolved: { connectionId: 'cnx-claude', model: 'opus' },
        boxDefault: { connectionId: 'cnx-claude', model: 'opus' },
    }

    it.each(['ios/1.0.5 (78)', 'ios/1.0.5 (79)', 'android/1.0.5 (42)', 'android/1.0.5 (43)'])('answers %s without any plan window, and the rest as it was', client => {
        const answer = agentModelsForClient(request(client), withUsage)
        expect(answer.groups.every(group => !('planWindows' in group))).toBe(true)
        expect(answer.groups.map(({ connectionId, models }) => ({ connectionId, models }))).toEqual(withUsage.groups.map(({ connectionId, models }) => ({ connectionId, models })))
        expect(answer).toMatchObject({ resolved: withUsage.resolved, boxDefault: withUsage.boxDefault })
    })

    it.each(['ios/1.0.5 (77)', 'ios/1.0.6 (80)', 'android/1.0.5 (41)', 'android/1.0.6 (44)', undefined])('hands %s its plan windows', client => {
        expect(agentModelsForClient(request(client), withUsage).groups.map(group => group.planWindows)).toEqual([withUsage.groups[0].planWindows, windows])
    })
})

describe('clientReadsForemanRuns', () => {
    it('holds for no build until the first one that reads on screen is named', () => {
        expect(clientReadsForemanRuns(request('ios/1.0.4 (46)'))).toBe(false)
        expect(clientReadsForemanRuns(request('android/1.0.4 (14)'))).toBe(false)
        expect(clientReadsForemanRuns(request())).toBe(false)
    })

    it('holds from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_FOREMAN_RUNS_BUILD', '46')
        vi.stubEnv('MOBILE_ANDROID_FOREMAN_RUNS_BUILD', '14')
        expect(clientReadsForemanRuns(request('ios/1.0.3 (45)'))).toBe(false)
        expect(clientReadsForemanRuns(request('ios/1.0.4 (46)'))).toBe(true)
        expect(clientReadsForemanRuns(request('android/1.0.3 (13)'))).toBe(false)
        expect(clientReadsForemanRuns(request('android/1.0.4 (14)'))).toBe(true)
        expect(clientReadsForemanRuns(request())).toBe(false)
    })
})

// What iOS 45 to 51 and Android 13 to 18 parse a coworker's look against.
const shippedBoardAgentSchema = boardAgentSchema.extend({ look: coworkerLookSchema.extend({ color: z.enum(COWORKER_COLORS) }).nullable().optional() })

describe('boardAgentsForClient', () => {
    const orange: BoardAgent = { ...agentView.agent, id: 'a2', look: { eyes: 'pill', mouth: 'none', color: '#ff7a00', material: 'fluffy' } }
    const blue: BoardAgent = { ...agentView.agent, id: 'a3', look: { eyes: 'pill', mouth: 'none', color: '#0f52ff' } }
    const undressed: BoardAgent = { ...agentView.agent, id: 'a4', look: null }
    const agents = [orange, blue, undressed]

    it('sends a build that knows only the hashed colours the closest of them, which it parses', () => {
        for (const client of ['ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            const answer = boardAgentsForClient(request(client), agents)
            expect(answer.map(agent => agent.look?.color ?? null)).toEqual(['#f0127f', '#0f52ff', null])
            expect(answer[0].look).toMatchObject({ eyes: 'pill', mouth: 'none', material: 'fluffy' })
            for (const agent of answer) expect(shippedBoardAgentSchema.safeParse(agent).success).toBe(true)
            expect(shippedBoardAgentSchema.safeParse(agentViewForClient(request(client), { ...agentView, agent: orange }).agent).success).toBe(true)
        }
    })

    it('hands a free colour as it is from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_FREE_COLOR_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_FREE_COLOR_BUILD', '19')
        expect(boardAgentsForClient(request('ios/1.1.0 (52)'), agents)).toEqual(agents)
        expect(boardAgentsForClient(request('android/1.1.0 (19)'), agents)).toEqual(agents)
        expect(agentViewForClient(request('ios/1.1.0 (52)'), { ...agentView, agent: orange }).agent.look?.color).toBe('#ff7a00')
        expect(boardAgentsForClient(request('ios/1.0.9 (51)'), agents)[0].look?.color).toBe('#f0127f')
    })

    const pictured: BoardAgent = { ...orange, look: { ...orange.look!, sticker: { kind: 'image', src: 'data:image/png;base64,iVBORw0KGgo=' } } }

    it('leaves the sticker out for every build while no build is named', () => {
        vi.stubEnv('MOBILE_IOS_FREE_COLOR_BUILD', '52')
        for (const client of ['ios/1.1.0 (52)', 'ios/1.0.9 (51)', 'android/1.1.0 (40)']) {
            expect(boardAgentsForClient(request(client), [pictured])[0].look).not.toHaveProperty('sticker')
            expect(agentViewForClient(request(client), { ...agentView, agent: pictured }).agent.look).not.toHaveProperty('sticker')
        }
        expect(boardAgentsForClient(request('ios/1.1.0 (52)'), [pictured])[0].look).toEqual(orange.look)
    })

    it('hands the sticker from the build named for its platform, and only to it', () => {
        vi.stubEnv('MOBILE_IOS_FREE_COLOR_BUILD', '52')
        vi.stubEnv('MOBILE_IOS_STICKER_BUILD', '70')
        vi.stubEnv('MOBILE_ANDROID_STICKER_BUILD', '35')
        expect(boardAgentsForClient(request('ios/1.2.0 (70)'), [pictured])[0].look).toEqual(pictured.look)
        expect(agentViewForClient(request('ios/1.2.0 (70)'), { ...agentView, agent: pictured }).agent.look?.sticker).toEqual(pictured.look?.sticker)
        expect(boardAgentsForClient(request('ios/1.1.9 (69)'), [pictured])[0].look).not.toHaveProperty('sticker')
        expect(boardAgentsForClient(request('android/1.2.0 (35)'), [pictured])[0].look?.sticker).toEqual(pictured.look?.sticker)
        expect(boardAgentsForClient(request('android/1.1.9 (34)'), [pictured])[0].look).not.toHaveProperty('sticker')
        expect(boardAgentsForClient(request(), [pictured])[0].look).not.toHaveProperty('sticker')
    })
})

describe('messagesForClient', () => {
    const quote = { from: 'Nova', messageId: 'engine-a1', text: 'The split:\n\n7 are hiring right now' }
    const reply: ConversationMessage = { id: 'u2', role: 'user', parts: [{ type: 'text', text: prependQuote('Which ones?', quote) }] }
    const ownPassage: ConversationMessage = { id: 'u3', role: 'user', parts: [{ type: 'text', text: prependQuote('', { ...quote, from: QUOTE_FROM_USER }) }] }
    const answer: ConversationMessage = { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'On it.' }] }
    const messages = [reply, ownPassage, answer]

    it('sends a build from before quotes the passage as a markdown quote', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            const [quoted, own, untouched] = messagesForClient(request(client), messages)
            expect(quoted.parts).toEqual([{ type: 'text', text: '> **Nova** · The split: · 7 are hiring right now\n\nWhich ones?' }])
            expect(own.parts).toEqual([{ type: 'text', text: '> The split: · 7 are hiring right now' }])
            expect(untouched).toBe(answer)
        }
    })

    it('hands the quote as it is from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_QUOTE_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_QUOTE_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_SERVICE_COMPUTER_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_SERVICE_COMPUTER_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_FORKED_FROM_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_FORKED_FROM_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_CALL_END_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_CALL_END_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_CONVERSATION_LINK_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_CONVERSATION_LINK_BUILD', '19')
        expect(messagesForClient(request('ios/1.1.0 (52)'), messages)).toBe(messages)
        expect(messagesForClient(request('android/1.1.0 (19)'), messages)).toBe(messages)
        expect(messagesForClient(request('ios/1.0.9 (51)'), messages)[0].parts[0]).toMatchObject({ text: expect.stringMatching(/^> \*\*Nova\*\*/) })
    })
})

describe('the conversations a coworker found', () => {
    const shown = { status: 'shown', conversations: [{ id: 'row-1', title: 'Weekly Stripe report', updatedAt: '2026-12-22T09:00:00Z' }, { id: 'row-2', title: 'Old Stripe test', updatedAt: '2026-11-02T09:00:00Z', archived: true }] }
    const step = { type: 'tool-rerun_hub_show_conversations', toolCallId: 'c1', state: 'output-available', input: { sessionIds: ['e1', 'e2'] }, output: shown }
    const answer: ConversationMessage = { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Here they are.' }, step] }

    it('reads as their titles under the step to a build from before the cards', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            expect(messagesForClient(request(client), [answer])[0].parts).toEqual([{ type: 'text', text: 'Here they are.' }, step, { type: 'text', text: '- **Weekly Stripe report**\n- **Old Stripe test**' }])
        }
    })

    it('stays the cards from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_CONVERSATION_LINK_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_CONVERSATION_LINK_BUILD', '50')
        expect(messagesForClient(request('ios/1.3.0 (90)'), [answer])[0].parts).toEqual(answer.parts)
        expect(messagesForClient(request('android/1.3.0 (50)'), [answer])[0].parts).toEqual(answer.parts)
        expect(messagesForClient(request('ios/1.2.9 (89)'), [answer])[0].parts).toHaveLength(3)
    })
})

describe('the line a forked thread opens on', () => {
    const opening: ConversationMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: buildForkedFromMessage({ sessionId: 's-origin', title: 'Weekly agency follow-up' }) }] }

    it('reads in words to a build from before forks', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            expect(messagesForClient(request(client), [opening])[0].parts).toEqual([{ type: 'text', text: 'Forked from **Weekly agency follow-up**' }])
        }
    })

    it('stays a block from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_FORKED_FROM_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_FORKED_FROM_BUILD', '50')
        expect(messagesForClient(request('ios/1.3.0 (90)'), [opening])[0].parts).toEqual(opening.parts)
        expect(messagesForClient(request('android/1.3.0 (50)'), [opening])[0].parts).toEqual(opening.parts)
        expect(messagesForClient(request('ios/1.2.9 (89)'), [opening])[0].parts[0]).toMatchObject({ text: 'Forked from **Weekly agency follow-up**' })
    })
})

describe('the end of a task sent to another coworker', () => {
    const woken: ConversationMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: buildCallEndMessage({ coworker: 'Enrich and Sync', callSessionId: 's-call', state: 'failed', report: 'It ran out of credits.' }) }] }

    it('reads in words to a build from before the divider', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            expect(messagesForClient(request(client), [woken])[0].parts).toEqual([{ type: 'text', text: '**Enrich and Sync**: failed\n\nIt ran out of credits.' }])
        }
    })

    it('stays a block from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_CALL_END_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_CALL_END_BUILD', '50')
        expect(messagesForClient(request('ios/1.3.0 (90)'), [woken])[0].parts).toEqual(woken.parts)
        expect(messagesForClient(request('android/1.3.0 (50)'), [woken])[0].parts).toEqual(woken.parts)
        expect(messagesForClient(request('ios/1.2.9 (89)'), [woken])[0].parts[0]).toMatchObject({ text: expect.stringMatching(/^\*\*Enrich and Sync\*\*: failed/) })
    })
})

describe('an app the user chose to have done on the computer', () => {
    const text = serializeServiceSetupResult([
        { slug: 'whatsapp-pro', name: 'WhatsApp Pro', outcome: 'computer', site: 'WhatsApp Web' },
        { slug: 'gmail', name: 'Gmail', outcome: 'connected' },
    ])
    const messages: ConversationMessage[] = [{ id: 'u1', role: 'user', parts: [{ type: 'text', text }] }]

    it('reads as skipped to a build from before the choice', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            const [reply] = messagesForClient(request(client), messages)
            expect(reply.parts).toEqual([{ type: 'text', text: 'App setup result:\n- WhatsApp Pro: skipped\n- Gmail: connected\n\nPlease continue.' }])
        }
    })

    it('stays as it is from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_QUOTE_BUILD', '52')
        vi.stubEnv('MOBILE_IOS_SERVICE_COMPUTER_BUILD', '60')
        expect(messagesForClient(request('ios/1.2.0 (60)'), messages)[0].parts).toEqual(messages[0].parts)
        expect(messagesForClient(request('ios/1.1.0 (59)'), messages)[0].parts[0]).toMatchObject({ text: expect.stringContaining('- WhatsApp Pro: skipped') })
    })
})

// What every build until the one that reads xhigh, max and ultra parses a reasoning effort against.
const shippedEffortSchema = z.enum(['low', 'medium', 'high']).nullable()

describe('a reasoning effort beyond high', () => {
    const deep = (effort: 'xhigh' | 'max' | 'ultra' | 'medium') => ({
        models: { ...models, pinned: { connectionId: 'cnx-claude', model: 'claude-opus-5-5', effort } },
        view: agentViewSchema.parse({ ...agentView, detail: { ...agentView.detail, config: { ...agentView.detail!.config, provider: 'claude', connectionId: 'cnx-claude', model: 'claude-opus-5-5', effort } } }),
    })

    it('reads as high on a build from before, which it parses', () => {
        for (const client of [undefined, 'ios/1.2.0 (67)', 'android/1.2.0 (32)']) {
            for (const effort of ['xhigh', 'max', 'ultra'] as const) {
                const { models: pinned, view: deepView } = deep(effort)
                const answeredModels = agentModelsForClient(request(client), pinned)
                const answeredView = agentViewForClient(request(client), deepView)
                expect(answeredModels.pinned?.effort).toBe('high')
                expect(answeredView.detail?.config.effort).toBe('high')
                expect(shippedEffortSchema.safeParse(answeredModels.pinned?.effort).success).toBe(true)
            }
        }
    })

    it('leaves the three common levels as they are', () => {
        const { models: pinned, view: mediumView } = deep('medium')
        expect(agentModelsForClient(request('ios/1.2.0 (67)'), pinned).pinned?.effort).toBe('medium')
        expect(agentViewForClient(request('ios/1.2.0 (67)'), mediumView).detail?.config.effort).toBe('medium')
    })

    it('hands it as it is from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_DEEP_EFFORT_BUILD', '68')
        vi.stubEnv('MOBILE_ANDROID_DEEP_EFFORT_BUILD', '33')
        const { models: pinned, view: maxView } = deep('max')
        expect(agentModelsForClient(request('ios/1.3.0 (68)'), pinned).pinned?.effort).toBe('max')
        expect(agentViewForClient(request('android/1.3.0 (33)'), maxView).detail?.config.effort).toBe('max')
        expect(agentModelsForClient(request('ios/1.2.0 (67)'), pinned).pinned?.effort).toBe('high')
    })
})
