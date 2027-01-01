import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sealBotSecrets } from '@/lib/apps/teams/connections'
import { forgetAppTokens } from '@/lib/apps/teams/tokens'
import { getRun } from '@/lib/engine/client'
import type { StoredNotification } from '@/lib/notifications/inbound'
import { fakeMicrosoft } from '@/test/fake-microsoft'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { relayToTeams } from './teams-outbound.service'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({ baseUrl: 'http://engine', apiKey: 'k' })) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun', appUrl: 'https://app.rerun.test' })) }))
vi.mock('@/lib/engine/client', () => ({ getRun: vi.fn() }))

const THREAD = '19:sales@thread.tacv2;messageid=17'
const KEY = `teams:11111111-2222-3333-4444-555555555555:${THREAD}`

function workspace({ channel = KEY as string | null, status = 'connected' } = {}) {
    return fakeSupabase(
        tableResolver({
            sessions: [{ id: 'row-1', agent_id: 'agent-1', channel, channel_run_id: 'run-1' }],
            app_connection_agents: [{ agent_id: 'agent-1', app_slug: 'teams', connection_id: 'c1' }],
            app_connections: [{ id: 'c1', workspace_id: 7, status, provider_account_id: 'bot-lea', provider_credentials: sealBotSecrets({ tenantId: 't', objectId: 'o', botName: 'b', clientSecret: 's', version: 1 }) }],
            app_connection_chats: [{ connection_id: 'c1', service_url: 'https://smba.test/emea/', last_message_at: '2026-12-31T10:00:00Z' }],
        }),
    ).client
}

const done = (overrides: Partial<StoredNotification> = {}) => ({ event: 'agent.message.completed', kind: 'done', agentId: 'eng-lea', sessionId: 'eng-s', runId: 'run-1', message: 'Here are…', timestamp: '2026-12-31T10:00:00Z', ...overrides }) as StoredNotification
const input = (notification: StoredNotification) => ({ workspaceId: 7, agent: { id: 'agent-1', engine_agent_id: 'eng-lea' }, conversationId: 'row-1', notification })

let microsoft: ReturnType<typeof fakeMicrosoft>
const posted = () => microsoft.to('/activities', 'POST').map(call => call.body as { text?: string; attachments?: object[] })

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'teams-outbound-test-key')
    forgetAppTokens()
    microsoft = fakeMicrosoft()
    vi.mocked(getRun).mockResolvedValue({ output: '**Done.** 20 leads.' } as never)
})

describe('relayToTeams', () => {
    it('posts the whole answer in the thread, at the address of the region', async () => {
        await relayToTeams(workspace(), input(done()))
        expect(posted()).toEqual([expect.objectContaining({ text: '**Done.** 20 leads.', textFormat: 'markdown' })])
        expect(microsoft.to('/activities')[0].url).toBe(`https://smba.test/emea/v3/conversations/${encodeURIComponent(THREAD)}/activities`)
    })

    it('says a run that failed, with the way back to it', async () => {
        await relayToTeams(workspace(), input(done({ kind: 'error' })))
        expect(posted()[0].text).toContain('https://app.rerun.test/?agent=agent-1')
    })

    it('raises an approval as a card, after what the coworker wrote', async () => {
        await relayToTeams(workspace(), input(done({ event: 'agent.notification', kind: 'approval', message: 'Send the offer', metadata: { toolCallId: 'call-1', toolName: 'request_approval', input: { action: 'Send the offer' } } } as never)))
        expect(posted()[0].text).toBe('**Done.** 20 leads.')
        expect(JSON.stringify(posted()[1].attachments)).toContain('Action.Execute')
    })

    it('stays out of a conversation of the app, of Slack, or of a run started in the app', async () => {
        await relayToTeams(workspace({ channel: null }), input(done()))
        await relayToTeams(workspace({ channel: 'slack:T1:C1:1.2' }), input(done()))
        await relayToTeams(workspace(), input(done({ runId: 'run-other' })))
        await relayToTeams(workspace({ status: 'deleted' }), input(done()))
        expect(microsoft.calls).toEqual([])
    })
})
