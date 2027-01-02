import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { afterResponse } from './route.test-mocks'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveWorkspaceMemberEmail, resolveWorkspaceOwner } from '@/app/api/_services/workspace-owner.service'
import { ensureSessionRow } from '@/app/api/_services/chat.service'
import { alertSignedOutAccounts, closeReconnectedAccounts, releaseSignedOutSessions } from '@/app/api/_services/ai-account-alert.service'
import { pushNotification, sendNotificationEmail } from '@rerun/cloud/email'
import { loadPresence } from '@/app/api/_services/presence.service'
import { captureServer } from '@rerun/analytics/server'
import { generateRunTitle } from '@/lib/ai/generate-run-title'
import { writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'
import { POST } from './route'
import { eqValue, notification, openWorld, request, WORKSPACE_ID, world } from './route.test-harness'

describe('POST /api/webhooks/engine, notifications', () => {
    let db: FakeSupabase

    beforeEach(() => {
        vi.clearAllMocks()
        db = openWorld()
    })

    it('answers 401 for a token that names no machine and stores nothing', async () => {
        const response = await POST(request(notification(), 'Bearer forged-key'))

        expect(response.status).toBe(401)
        expect(db.chainsOn('agents')).toHaveLength(0)
        expect(db.writes('notifications')).toHaveLength(0)
    })

    it('looks the agent up inside the workspace the token names', async () => {
        const response = await POST(request(notification()))

        expect(response.status).toBe(202)
        const [lookup] = db.chainsOn('agents')
        expect(eqValue(lookup, 'workspace_id')).toBe(WORKSPACE_ID)
        expect(eqValue(lookup, 'engine_agent_id')).toBe('engine-own')
        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ workspace_id: WORKSPACE_ID, agent_id: 'agent-own', space_id: 'space-1' }) })])
    })

    it('never attaches an agent of another workspace to the notification', async () => {
        const response = await POST(request(notification({ agentId: 'engine-foreign' })))

        expect(response.status).toBe(202)
        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ workspace_id: WORKSPACE_ID, agent_id: null, space_id: null }) })])
    })

    it('never mirrors a session for an agent of another workspace', async () => {
        const response = await POST(request(notification({ event: 'agent.session.created', agentId: 'engine-foreign' })))

        expect(response.status).toBe(202)
        expect(ensureSessionRow).not.toHaveBeenCalled()
    })

    it('resolves the originating agent inside the same workspace only', async () => {
        const response = await POST(request(notification({ event: 'agent.session.created', originAgentId: 'engine-foreign', source: 'delegate' })))

        expect(response.status).toBe(202)
        const originLookup = db.chainsOn('agents')[1]
        expect(eqValue(originLookup, 'workspace_id')).toBe(WORKSPACE_ID)
        expect(ensureSessionRow).toHaveBeenCalledWith('agent-own', 'engine-session', 'Scheduled run', expect.objectContaining({ originAgentId: null }))
    })

    // RER-704: the Chief of Staff calls a coworker for a member who does not follow it.
    it('makes the member behind a call a participant of the conversation it opens', async () => {
        vi.mocked(ensureSessionRow).mockResolvedValueOnce('session-row-1')

        await POST(request(notification({ event: 'agent.session.created', source: 'agent', metadata: { authorId: 'user-1' } })))

        expect(db.writes('session_participants')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ session_id: 'session-row-1', user_id: 'user-1' }) })])
    })

    it('leaves at rest a conversation a person opened without a run', async () => {
        await POST(request(notification({ event: 'agent.session.created', source: 'dashboard', title: 'Create event' })))

        expect(ensureSessionRow).toHaveBeenCalledWith('agent-own', 'engine-session', 'Create event', expect.objectContaining({ status: 'idle', source: 'dashboard' }))
    })

    it('moves the row of a conversation written without a run, and stores no notification', async () => {
        const response = await POST(request(notification({ event: 'agent.session.written' })))

        expect(response.status).toBe(202)
        const [touch] = db.writes('sessions')
        expect(Object.keys(touch!.payload as object)).toEqual(['updated_at'])
        expect(eqValue(touch!.filters, 'engine_session_id')).toBe('engine-session')
        expect(db.writes('notifications')).toEqual([])
    })

    it('makes nobody outside the workspace a participant of a conversation a call opens', async () => {
        vi.mocked(ensureSessionRow).mockResolvedValueOnce('session-row-1')

        await POST(request(notification({ event: 'agent.session.created', source: 'agent', metadata: { authorId: 'stranger' } })))

        expect(db.writes('session_participants')).toEqual([])
    })

    it('routes the approval of a called coworker to the member behind the call', async () => {
        vi.mocked(ensureSessionRow).mockResolvedValueOnce('session-row-1')
        await POST(request(notification({ event: 'agent.session.created', source: 'agent', metadata: { authorId: 'user-1' } })))
        world.session = { id: 'session-row-1', source: 'agent' }
        world.participants = db.writes('session_participants').map(write => (write.payload as { user_id: string }).user_id)

        await POST(request(notification({ kind: 'approval', message: 'Wants to use #thinkcentre', metadata: { toolName: 'request_computer_access' } })))

        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ source: 'agent', recipients: { 'user-1': 'mine' } }) })])
    })

    it.each(['done', 'error'])('leaves the end (%s) of a called run to whoever follows the coworker, not the member behind the call', async kind => {
        world.session = { id: 'session-row-1', source: 'agent' }
        world.participants = ['user-1']
        world.prefsOf['user-2'] = { version: 2, email: true, coworkers: { 'agent-own': { mode: 'default', follow: true } } }

        await POST(request(notification({ event: 'agent.message.completed', kind, message: 'Message completed', metadata: { source: 'chat', status: kind } })))

        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ recipients: { 'user-2': 'followed' } }) })])
    })

    it('gives the member the end of the run their answer started in a called conversation', async () => {
        world.session = { id: 'session-row-1', source: 'agent' }
        world.participants = ['user-1']

        await POST(request(notification({ event: 'agent.message.completed', kind: 'done', message: 'Message completed', metadata: { source: 'chat', status: 'done', authorId: 'user-1' } })))

        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ recipients: { 'user-1': 'mine' } }) })])
    })

    // A workspace of several members used to credit every run to its owner.
    it('credits a finished chat run to the member who sent the message', async () => {
        vi.mocked(resolveWorkspaceMemberEmail).mockResolvedValueOnce('member@rerun.test')

        await POST(request(notification({ event: 'agent.message.completed', kind: 'done', metadata: { authorId: 'user-2' } })))

        expect(resolveWorkspaceMemberEmail).toHaveBeenCalledWith(WORKSPACE_ID, 'user-2')
        expect(captureServer).toHaveBeenCalledWith('member@rerun.test', 'agent_run_completed', expect.any(Object), expect.any(Object))
    })

    it('falls back to the owner when the engine names no author', async () => {
        vi.mocked(resolveWorkspaceOwner).mockResolvedValueOnce({ userId: 'user-1', email: 'owner@rerun.test' })

        await POST(request(notification({ event: 'agent.message.completed', kind: 'done', metadata: {} })))

        expect(resolveWorkspaceMemberEmail).not.toHaveBeenCalled()
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'agent_run_completed', expect.any(Object), expect.any(Object))
    })

    it('routes a question to the member waiting on it, not to the whole workspace', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']

        await POST(request(notification({ kind: 'question' })))

        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ source: 'dashboard', recipients: { 'user-2': 'mine' } }) })])
    })

    it('hands a scheduled task nobody follows to the owner, who keeps it', async () => {
        world.session = { id: 'session-1', source: 'schedule' }
        vi.mocked(resolveWorkspaceOwner).mockResolvedValue({ userId: 'user-1', email: 'owner@rerun.test' })

        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'error', source: 'schedule', metadata: { scheduleSlug: 'weekly' } })))

        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ recipients: { 'user-1': 'followed' } }) })])
        expect(db.writes('workspace_members')).toEqual([expect.objectContaining({ payload: { notification_prefs: expect.objectContaining({ coworkers: { 'agent-own': { mode: 'default', follow: true } } }) } })])
    })

    // A failed read must neither send the account's settings in place of this workspace's, nor write them over its settings there.
    it('keeps the notification and writes no settings when the members\' settings cannot be read', async () => {
        world.session = { id: 'session-1', source: 'schedule' }
        vi.mocked(resolveWorkspaceOwner).mockResolvedValue({ userId: 'user-1', email: 'owner@rerun.test' })
        world.memberPrefsReadFails = true

        const response = await POST(request(notification({ event: 'agent.schedule.completed', kind: 'error', source: 'schedule', metadata: { scheduleSlug: 'weekly' } })))

        expect(response.status).toBe(202)
        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ recipients: {} }) })])
        expect(db.writes('workspace_members')).toEqual([])
        expect(db.writes('users')).toEqual([])
    })

    it('emails a member who is away once per incident, saying why', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']

        await POST(request(notification({ kind: 'question' })))
        world.incidentOpens = false
        await POST(request(notification({ kind: 'question' })))

        expect(sendNotificationEmail).toHaveBeenCalledTimes(1)
        expect(sendNotificationEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'user-2@acme.io', kind: 'question', reason: 'You started this run.' }))
        expect(db.chainsOn('rpc:open_notification_incident')[0][0].args[1]).toEqual({ p_user_id: 'user-2', p_source_key: 'engine-own:session:engine-session' })
    })

    it('drops the incident when its email never left, so the next failure can try again', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']
        vi.mocked(sendNotificationEmail).mockResolvedValue({ ok: false, error: 'boom' })

        await POST(request(notification({ kind: 'question' })))

        const dropped = db.chainsOn('notification_incidents').filter(chain => writeMethodOf(chain) === 'delete')
        expect(dropped).toHaveLength(1)
        expect(eqValue(dropped[0], 'user_id')).toBe('user-2')
        expect(eqValue(dropped[0], 'source_key')).toBe('engine-own:session:engine-session')
    })

    it('keeps the incident open once its email left', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']

        await POST(request(notification({ kind: 'question' })))

        expect(sendNotificationEmail).toHaveBeenCalledTimes(1)
        expect(db.chainsOn('notification_incidents')).toHaveLength(0)
    })

    it('emails nobody who has the app open', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']
        vi.mocked(loadPresence).mockResolvedValueOnce([{ user_id: 'user-2', last_seen_at: new Date().toISOString() }])

        await POST(request(notification({ kind: 'question' })))

        expect(sendNotificationEmail).not.toHaveBeenCalled()
        expect(db.chainsOn('rpc:open_notification_incident')).toHaveLength(0)
    })

    it('titles a finished scheduled run after what it did and keeps the routine name', async () => {
        world.session = { id: 'session-1', source: 'schedule', title: 'Daily missions apply', automation_name: 'Daily missions apply' }
        vi.mocked(generateRunTitle).mockResolvedValue({ title: '4 applications sent: Doctolib, Qonto', nothingToReport: false })

        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'done', source: 'schedule', metadata: { scheduleSlug: 'daily', finalText: 'I sent 4 applications…' } })))
        await afterResponse()

        expect(generateRunTitle).toHaveBeenCalledWith('Daily missions apply', 'I sent 4 applications…', false, 'eu')
        const update = db.writes('sessions').find(write => write.payload && 'outcome' in (write.payload as object))
        expect(update?.payload).toEqual({ automation_name: 'Daily missions apply', outcome: 'done', title: '4 applications sent: Doctolib, Qonto' })
    })

    it('marks a run that found nothing and one that failed', async () => {
        world.session = { id: 'session-1', source: 'schedule', title: 'Daily missions apply', automation_name: 'Daily missions apply' }
        vi.mocked(generateRunTitle).mockResolvedValueOnce({ title: 'No new mission', nothingToReport: true }).mockResolvedValueOnce(null)

        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'done', source: 'schedule', metadata: { scheduleSlug: 'daily', finalText: 'Nothing new today' } })))
        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'error', source: 'schedule', runId: 'run-2', metadata: { scheduleSlug: 'daily', error: 'LinkedIn session expired' } })))
        await afterResponse()

        const outcomes = db.writes('sessions').filter(write => write.payload && 'outcome' in (write.payload as object)).map(write => write.payload)
        expect(outcomes).toEqual([
            { automation_name: 'Daily missions apply', outcome: 'nothing', title: 'No new mission' },
            { automation_name: 'Daily missions apply', outcome: 'failed' },
        ])
    })

    it('keeps the name someone gave the run, and still records how it ended', async () => {
        world.session = { id: 'session-1', source: 'schedule', title: 'Monday applications', automation_name: 'Daily missions apply' }
        vi.mocked(generateRunTitle).mockResolvedValue({ title: '4 applications sent: Doctolib, Qonto', nothingToReport: false })

        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'done', source: 'schedule', metadata: { scheduleSlug: 'daily', finalText: 'I sent 4 applications…' } })))
        await afterResponse()

        const update = db.writes('sessions').find(write => write.payload && 'outcome' in (write.payload as object))
        expect(update?.payload).toEqual({ automation_name: 'Daily missions apply', outcome: 'done' })
    })

    it('leaves the title of a run from an engine that sent no answer', async () => {
        world.session = { id: 'session-1', source: 'schedule', title: 'Daily missions apply', automation_name: null }

        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'done', source: 'schedule', metadata: { scheduleSlug: 'daily' } })))
        await afterResponse()

        expect(generateRunTitle).not.toHaveBeenCalled()
        expect(db.writes('sessions').map(write => write.payload)).toContainEqual({ automation_name: 'Daily missions apply', outcome: 'done' })
    })

    it('closes the incidents of a schedule that works again, and emails nobody about it', async () => {
        world.session = { id: 'session-1', source: 'schedule' }
        world.resolvedUsers = ['user-1']

        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'done', source: 'schedule', metadata: { scheduleSlug: 'weekly' } })))

        expect(db.chainsOn('rpc:resolve_notification_incidents').map(chain => chain[0].args[1])).toEqual([{ p_source_key: 'engine-own:schedule:weekly' }, { p_source_key: 'engine-own:session:engine-session' }])
        expect(sendNotificationEmail).not.toHaveBeenCalled()
    })

    // RER-939: the settings chosen in another workspace used to decide for this one.
    it('follows the settings the member chose in this workspace, not the account’s', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']
        world.prefsOf['user-2'] = { version: 2, email: true, scope: 'everything' }
        world.memberPrefsOf['user-2'] = { version: 2, email: true, scope: 'nothing' }

        await POST(request(notification({ kind: 'question' })))

        expect(db.writes('notifications')).toHaveLength(1)
        expect(sendNotificationEmail).not.toHaveBeenCalled()
    })

    it('emails nobody who did not turn Email on', async () => {
        world.prefsOf = { 'user-1': null, 'user-2': { version: 2, scope: 'mine' } }
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']

        await POST(request(notification({ kind: 'question' })))

        expect(db.writes('notifications')).toHaveLength(1)
        expect(sendNotificationEmail).not.toHaveBeenCalled()
        expect(db.chainsOn('rpc:open_notification_incident')).toHaveLength(0)
    })

    it('stops at three emails a day for one person, and leaves the incident open to another day', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']
        world.sentToday = 4

        await POST(request(notification({ kind: 'question' })))

        expect(sendNotificationEmail).not.toHaveBeenCalled()
        expect(db.writes('notification_email_dispatches').map(write => write.method)).toEqual(['insert', 'delete'])
        expect(db.chainsOn('notification_incidents').filter(chain => writeMethodOf(chain) === 'delete')).toHaveLength(1)
    })

    it('sends the third email of the day', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']
        world.sentToday = 3

        await POST(request(notification({ kind: 'question' })))

        expect(sendNotificationEmail).toHaveBeenCalledTimes(1)
        expect(db.writes('notification_email_dispatches')).toEqual([expect.objectContaining({ method: 'insert', payload: expect.objectContaining({ user_id: 'user-2', status: 'sent', kind: 'question' }) })])
    })

    it.each([
        ['an anonymous visitor', { is_anonymous: true }],
        ['a banned account', { banned_until: '2999-01-01T00:00:00Z' }],
        ['an address that can receive nothing', { email: 'someone@example.com' }],
    ])('never writes to %s', async (_who, user) => {
        world.authUser = user
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']

        await POST(request(notification({ kind: 'question' })))

        expect(sendNotificationEmail).not.toHaveBeenCalled()
    })

    it('never writes to an address on a domain blocked for abuse', async () => {
        world.blockedDomain = true
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']

        await POST(request(notification({ kind: 'question' })))

        expect(sendNotificationEmail).not.toHaveBeenCalled()
    })

    it('keeps a proposed skill out of the mailbox: it holds no run', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']

        await POST(request(notification({ kind: 'approval', metadata: { toolName: 'skill_propose' } })))

        expect(sendNotificationEmail).not.toHaveBeenCalled()
    })

    it('names the app a coworker waits for, and says why in its own words', async () => {
        world.session = { id: 'session-1', source: 'dashboard' }
        world.participants = ['user-2']

        await POST(request(notification({ kind: 'connector', message: 'Set up gmail', metadata: { toolName: 'suggest_service', input: { services: [{ slug: 'gmail', reason: 'I need Gmail to sort the support inbox.' }] } } })))

        expect(sendNotificationEmail).toHaveBeenCalledWith(expect.objectContaining({ app: 'Gmail', message: 'I need Gmail to sort the support inbox.' }))
    })

    it('keeps a broken run in the inbox, without an email', async () => {
        world.session = { id: 'session-1', source: 'schedule' }
        world.prefsOf['user-2'] = { version: 2, email: true, coworkers: { 'agent-own': { mode: 'default', follow: true } } }

        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'error', source: 'schedule', message: 'Schedule "weekly" failed: boom', metadata: { scheduleSlug: 'weekly', error: 'The Google Sheets token expired.' } })))

        expect(db.writes('notifications')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ kind: 'error' }) })])
        expect(sendNotificationEmail).not.toHaveBeenCalled()
    })

    it('leaves a run its account turned away to the alert of the account', async () => {
        world.session = { id: 'session-1', source: 'schedule' }
        world.prefsOf['user-2'] = { version: 2, email: true, coworkers: { 'agent-own': { mode: 'default', follow: true } } }

        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'error', source: 'schedule', metadata: { scheduleSlug: 'weekly', errorCode: 'provider_unauthorized', provider: 'claude', error: '401' } })))
        await afterResponse()

        expect(sendNotificationEmail).not.toHaveBeenCalled()
        expect(alertSignedOutAccounts).toHaveBeenCalledWith(WORKSPACE_ID, 'claude')
    })

    it('alerts about no account for a run that broke on something else', async () => {
        await POST(request(notification({ event: 'agent.schedule.completed', kind: 'error', source: 'schedule', metadata: { scheduleSlug: 'weekly', errorCode: 'provider_overloaded' } })))
        await afterResponse()

        expect(alertSignedOutAccounts).not.toHaveBeenCalled()
    })

    it('closes the alert of the account a run went through on', async () => {
        await POST(request(notification({ event: 'agent.message.completed', kind: 'done', metadata: { provider: 'claude' } })))
        await afterResponse()

        expect(closeReconnectedAccounts).toHaveBeenCalledWith(WORKSPACE_ID, 'claude')
    })

    it.each([
        ['on the Rerun credit', { event: 'agent.message.completed', kind: 'done', metadata: { provider: 'rerun' } }],
        ['that names no provider', { event: 'agent.message.completed', kind: 'done' }],
        ['that was stopped', { event: 'agent.message.completed', kind: 'done', metadata: { provider: 'claude', status: 'cancelled' } }],
        ['that broke', { event: 'agent.message.completed', kind: 'error', metadata: { provider: 'claude' } }],
        ['that asks a question', { kind: 'question', metadata: { provider: 'claude' } }],
    ])('closes no alert for a run %s', async (_, overrides) => {
        await POST(request(notification(overrides)))
        await afterResponse()

        expect(closeReconnectedAccounts).not.toHaveBeenCalled()
    })

    it('closes the alerts of the accounts that work again once one is connected', async () => {
        await POST(request({ event: 'box.connection.connected', kind: 'info', agentId: null, message: 'claude', timestamp: '2026-11-24T10:00:00.000Z' }))
        await afterResponse()

        expect(closeReconnectedAccounts).toHaveBeenCalledWith(WORKSPACE_ID)
    })

    it('releases the conversations the refused account stopped once it is connected again, for its provider', async () => {
        await POST(request({ event: 'box.connection.connected', kind: 'info', agentId: null, message: 'claude', timestamp: '2026-11-24T10:00:00.000Z' }))
        await afterResponse()

        expect(releaseSignedOutSessions).toHaveBeenCalledWith(WORKSPACE_ID, 'claude')
    })

    it('stores a heads-up of the Chief of Staff for the member whose thread it ran in, and pushes it under its name', async () => {
        world.session = { id: 'thread-1', source: 'dashboard', owner_user_id: 'user-2' }

        const response = await POST(request(notification({ agentId: FOREMAN_AGENT_ID, message: 'Your weekly digest is ready' })))

        expect(response.status).toBe(202)
        const insert = db.chainsOn('notifications').flat().find(call => call.method === 'insert')
        expect(insert?.args[0]).toMatchObject({ workspace_id: WORKSPACE_ID, agent_id: 'agent-cos', space_id: null, engine_agent_id: FOREMAN_AGENT_ID, engine_session_id: 'engine-session', kind: 'info', recipients: { 'user-2': 'mine' } })
        expect(pushNotification).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ agentId: FOREMAN_AGENT_ID, agentName: 'Chief of Staff', conversationId: 'thread-1', recipients: { 'user-2': 'mine' } }))
    })

    it('tells only the member who holds the thread that the Chief of Staff is waiting on them, with buttons', async () => {
        world.session = { id: 'thread-1', source: 'dashboard', owner_user_id: 'user-2' }
        world.participants = ['user-1']

        await POST(request(notification({ agentId: FOREMAN_AGENT_ID, kind: 'question', metadata: { toolName: 'ask_user', toolCallId: 'call-1' } })))

        const insert = db.chainsOn('notifications').flat().find(call => call.method === 'insert')
        expect(insert?.args[0]).toMatchObject({ agent_id: 'agent-cos', kind: 'question', recipients: { 'user-2': 'mine' } })
        expect(pushNotification).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ agentId: FOREMAN_AGENT_ID, conversationId: 'thread-1', recipients: { 'user-2': 'mine' } }))
    })

    it('tells nobody about a run of the Chief of Staff whose thread the hub does not know', async () => {
        world.session = null

        await POST(request(notification({ agentId: FOREMAN_AGENT_ID, kind: 'error' })))

        const insert = db.chainsOn('notifications').flat().find(call => call.method === 'insert')
        expect(insert?.args[0]).toMatchObject({ agent_id: 'agent-cos', recipients: {} })
        expect(sendNotificationEmail).not.toHaveBeenCalled()
    })

    it('marks the thread of a finished run of the Chief of Staff, and never counts it as a run of the team', async () => {
        world.session = { id: 'thread-1', source: 'dashboard', owner_user_id: 'user-2' }

        const response = await POST(request(notification({ agentId: FOREMAN_AGENT_ID, event: 'agent.message.completed', kind: 'done', metadata: { authorId: 'user-2' } })))

        expect(response.status).toBe(202)
        const update = db.writes('sessions').find(write => write.method === 'update')
        expect(update?.payload).toEqual({ status: 'idle', limit_resumes_at: null, last_message: 'Done with the report', last_message_from: 'agent', last_message_author_id: null, last_message_at: expect.any(String) })
        expect(captureServer).not.toHaveBeenCalled()
    })

    // RER-1630: the engine sends the end of a run again when the hub took too long, though the first one may have landed.
    it('records the end of a run the engine sends twice only once', async () => {
        const runEnd = notification({ event: 'agent.trigger.completed', kind: 'done', source: 'trigger', message: 'Trigger "Email to your address" completed', metadata: { source: 'trigger', status: 'done', triggerSlug: 'email-to-your-address' } })

        const first = await POST(request(runEnd))
        const writesOfTheFirst = db.calls.length
        const second = await POST(request(runEnd))

        expect([first.status, second.status]).toEqual([202, 202])
        expect(db.writes('notifications')).toHaveLength(1)
        expect(db.calls.slice(writesOfTheFirst).filter(call => ['insert', 'update', 'upsert', 'delete'].includes(call.method))).toEqual([])
        expect(pushNotification).toHaveBeenCalledTimes(1)
    })

    it('records both ends of a run that paused on its plan and ended at its resume', async () => {
        const runEnd = { event: 'agent.message.completed', kind: 'done', metadata: { source: 'chat', status: 'done' } }

        await POST(request(notification({ ...runEnd, timestamp: '2026-09-30T10:00:00.000Z' })))
        await POST(request(notification({ ...runEnd, timestamp: '2026-09-30T14:00:00.000Z' })))

        expect(db.writes('notifications')).toHaveLength(2)
    })

    // RER-1863: a notify_user the hub took more than 5 s to record was sent again by the engine, and rang twice.
    it('records a notify_user the engine sends twice only once', async () => {
        const headsUp = notification({ message: 'Trip Line weekly report' })

        const first = await POST(request(headsUp))
        const writesOfTheFirst = db.calls.length
        const second = await POST(request(headsUp))

        expect([first.status, second.status]).toEqual([202, 202])
        expect(db.writes('notifications')).toHaveLength(1)
        expect(db.calls.slice(writesOfTheFirst).filter(call => ['insert', 'update', 'upsert', 'delete'].includes(call.method))).toEqual([])
        expect(pushNotification).toHaveBeenCalledTimes(1)
    })

    it('records two notify_user of one run sent at two moments', async () => {
        await POST(request(notification({ message: 'First finding', timestamp: '2026-09-30T10:00:00.000Z' })))
        await POST(request(notification({ message: 'Second finding', timestamp: '2026-09-30T10:00:04.000Z' })))

        expect(db.writes('notifications')).toHaveLength(2)
    })

    it('records two notify_user of one run sent in the same millisecond', async () => {
        await POST(request(notification({ message: 'First finding', timestamp: '2026-09-30T10:00:00.000Z' })))
        await POST(request(notification({ message: 'Second finding', timestamp: '2026-09-30T10:00:00.000Z' })))

        expect(db.writes('notifications')).toHaveLength(2)
        expect(pushNotification).toHaveBeenCalledTimes(2)
    })
})
