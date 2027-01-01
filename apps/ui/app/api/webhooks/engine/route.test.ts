import { afterResponse } from './route.test-mocks'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { alertEndingSignIn, alertSignedOutAccounts } from '@/app/api/_services/ai-account-alert.service'
import { alertLostVaultEntry } from '@/app/api/_services/vault-alert.service'
import { sendNotificationEmail } from '@rerun/cloud/email'
import { captureServer } from '@rerun/analytics/server'
import type { FakeSupabase } from '@/test/supabase-fake'
import { POST } from './route'
import { BOX_KEY, eqValue, notification, openWorld, request, WORKSPACE_ID, world } from './route.test-harness'

describe('POST /api/webhooks/engine', () => {
    let db: FakeSupabase

    beforeEach(() => {
        vi.clearAllMocks()
        db = openWorld()
    })

    it.each([
        ['no authorization header', null],
        ['an empty bearer', 'Bearer '],
        ['a non bearer scheme', `Basic ${BOX_KEY}`],
    ])('answers 401 with %s and reads nothing', async (_label, authorization) => {
        const response = await POST(request(notification(), authorization))

        expect(response.status).toBe(401)
        expect(db.calls).toHaveLength(0)
    })

    it('answers 400 on a body that is not JSON', async () => {
        const response = await POST(request('{not json'))

        expect(response.status).toBe(400)
    })

    it('answers 400 on a payload that is neither a getting-started event nor a notification', async () => {
        const response = await POST(request(notification({ message: '' })))

        expect(response.status).toBe(400)
        expect(db.chainsOn('notifications')).toHaveLength(0)
    })

    describe('getting-started events', () => {
        it('answers 401 for a token that names no machine and records nothing', async () => {
            const response = await POST(request({ event: 'agent.schedule.created' }, 'Bearer forged-key'))

            expect(response.status).toBe(401)
            expect(eqValue(db.chainsOn('engine_pool')[0], 'engine_api_key')).toBe('forged-key')
            expect(db.writes('workspace_getting_started')).toHaveLength(0)
        })

        it('makes the member who asked for a schedule in a chat follow its coworker', async () => {
            const response = await POST(request({ event: 'agent.schedule.created', agentId: 'engine-own', metadata: { scheduleSlug: 'weekly', authorId: 'user-2' } }))

            expect(response.status).toBe(202)
            expect(db.writes('workspace_members')).toEqual([expect.objectContaining({ payload: { notification_prefs: expect.objectContaining({ coworkers: { 'agent-own': { mode: 'default', follow: true } } }) } })])
            expect(db.writes('users')).toEqual([])
        })

        it('never overrides a member who stopped following, nor follows for someone outside the workspace', async () => {
            world.prefsOf = { 'user-2': { version: 2, coworkers: { 'agent-own': { mode: 'default', follow: false } } } }
            await POST(request({ event: 'agent.trigger.created', agentId: 'engine-own', metadata: { triggerSlug: 'lead', authorId: 'user-2' } }))
            await POST(request({ event: 'agent.trigger.created', agentId: 'engine-own', metadata: { triggerSlug: 'lead', authorId: 'stranger' } }))

            expect(db.writes('workspace_members')).toEqual([])
            expect(db.writes('users')).toEqual([])
        })

        it('records the step on the workspace the token names', async () => {
            const response = await POST(request({ event: 'box.connection.connected' }))

            expect(response.status).toBe(202)
            const [written, reported] = db.writes('workspace_getting_started')
            expect(written).toEqual(expect.objectContaining({ method: 'upsert', payload: [{ workspace_id: WORKSPACE_ID, item: 'ai_provider' }] }))
            expect(reported).toEqual(expect.objectContaining({ method: 'update', payload: { reported_at: expect.any(String) } }))
        })
    })

    describe('a Vault entry signed out', () => {
        it('takes it without storing a notification: the entry itself says it', async () => {
            const response = await POST(request({ event: 'box.vault.signed_out', kind: 'connector', agentId: null, message: 'Linear', metadata: { itemId: 'item-1' } }))

            expect(response.status).toBe(202)
            expect(db.writes('notifications')).toEqual([])
        })

        it('tells the admins once the machine has its answer', async () => {
            await POST(request({ event: 'box.vault.signed_out', kind: 'connector', agentId: null, message: 'Linear', metadata: { itemId: 'item-1' } }))
            await afterResponse()

            expect(alertLostVaultEntry).toHaveBeenCalledWith(WORKSPACE_ID, 'item-1')
        })
    })

    // RER-1500: a backup took the run over, so no failed run tells the hub the account was signed out.
    describe('an AI account signed out under a run a backup carried on', () => {
        it('tells the admins about the accounts of that provider, without storing a notification', async () => {
            const response = await POST(request({ event: 'box.connection.signed_out', kind: 'info', agentId: null, message: 'claude' }))
            await afterResponse()

            expect(response.status).toBe(202)
            expect(db.writes('notifications')).toEqual([])
            expect(alertSignedOutAccounts).toHaveBeenCalledWith(WORKSPACE_ID, 'claude')
        })
    })

    // RER-2097: nothing failed yet, the admins have a few days to sign in again.
    describe('an AI account whose sign-in is about to end', () => {
        it('tells the admins about that account, without storing a notification', async () => {
            const response = await POST(request({ event: 'box.connection.sign_in_ending', kind: 'info', agentId: null, message: 'claude', metadata: { connectionId: 'conn-1' } }))
            await afterResponse()

            expect(response.status).toBe(202)
            expect(db.writes('notifications')).toEqual([])
            expect(alertEndingSignIn).toHaveBeenCalledWith(WORKSPACE_ID, 'conn-1')
        })
    })

    describe('a run paused on its plan', () => {
        const paused = { event: 'agent.message.completed', kind: 'error', message: 'Message failed: You have hit your usage limit', metadata: { status: 'paused', errorCode: 'provider_usage_limit', resumesAt: '2026-12-04T16:40:00.000Z', provider: 'codex' } }

        it('leaves the conversation idle until the hour it carries on at, and tells nobody of a failure', async () => {

            const response = await POST(request(notification(paused)))
            await afterResponse()

            expect(response.status).toBe(202)
            expect(db.writes('sessions').find(write => write.method === 'update')?.payload).toEqual({ status: 'idle', limit_resumes_at: '2026-12-04T16:40:00.000Z' })
            expect(db.chainsOn('notifications').flat().find(call => call.method === 'insert')).toBeUndefined()
            expect(sendNotificationEmail).not.toHaveBeenCalled()
            expect(captureServer).not.toHaveBeenCalled()
        })

        it('works again once a run of the conversation starts, and only on a paused conversation', async () => {
            const response = await POST(request({ event: 'agent.run.started', kind: 'info', agentId: 'engine-own', sessionId: 'engine-session', runId: 'run-2', message: 'schedule', source: 'chat', timestamp: '2026-12-04T16:40:30.000Z' }))

            expect(response.status).toBe(202)
            const lift = db.chainsOn('sessions').find(chain => chain.some(call => call.method === 'update'))
            expect(lift?.find(call => call.method === 'update')?.args[0]).toEqual({ status: 'working', limit_resumes_at: null })
            expect(lift).toEqual(expect.arrayContaining([expect.objectContaining({ method: 'eq', args: ['agent_id', 'agent-own'] }), expect.objectContaining({ method: 'eq', args: ['engine_session_id', 'engine-session'] }), expect.objectContaining({ method: 'not', args: ['limit_resumes_at', 'is', null] })]))
        })
    })
})
