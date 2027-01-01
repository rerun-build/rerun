import { beforeEach, describe, expect, it, vi } from 'vitest'
import { after } from 'next/server'
import { handleTeamsActivity, handleTeamsCardClick, mayBeForCoworker } from '@/app/api/_services/teams-inbound.service'
import { isFromMicrosoft } from '@/lib/apps/teams/jwt'
import { claimNewDelivery, markDeliveryProcessed, releaseDelivery } from '@/lib/apps/webhook-deliveries'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { POST } from './route'

vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_services/teams-inbound.service', () => ({ mayBeForCoworker: vi.fn(async () => true), handleTeamsActivity: vi.fn(), handleTeamsCardClick: vi.fn(async () => ({ statusCode: 200, type: 'message', value: 'ok' })) }))
vi.mock('@/lib/apps/teams/jwt', () => ({ isFromMicrosoft: vi.fn(async () => true) }))
vi.mock('@/lib/apps/webhook-deliveries', () => ({ claimNewDelivery: vi.fn(async () => true), markDeliveryProcessed: vi.fn(), releaseDelivery: vi.fn() }))

const ID = '0b6c1f8e-1111-4222-8333-444455556666'
const BOT = { id: '28:bot-lea' }
const message = { type: 'message', id: 'a1', serviceUrl: 'https://smba.test/', from: { id: '29:paul' }, recipient: BOT, conversation: { id: 'a:chat', conversationType: 'personal', tenantId: 'acme' } }

function connected(status = 'connected') {
    withServiceRole(fakeSupabase(tableResolver({ app_connections: [{ id: ID, workspace_id: 7, app_slug: 'teams', status, provider_account_id: 'bot-lea' }], workspace_apps: [{ workspace_id: 7, app_slug: 'teams', provider_team_id: 'acme' }] })))
}

const send = (body: unknown, connectionId = ID) => POST(new Request('https://hub.test/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { authorization: 'Bearer t' } }), { params: Promise.resolve({ connectionId }) })
const afterwards = () => (vi.mocked(after).mock.calls[0][0] as () => Promise<void>)()

beforeEach(() => {
    vi.clearAllMocks()
    connected()
})

describe('POST /api/webhooks/teams/[connectionId]', () => {
    it('answers at once and handles the message after the response, once', async () => {
        expect((await send(message)).status).toBe(200)
        expect(isFromMicrosoft).toHaveBeenCalledWith({ authorization: 'Bearer t', botAppId: 'bot-lea', serviceUrl: 'https://smba.test/' })
        expect(claimNewDelivery).toHaveBeenCalledWith(expect.anything(), `teams:${ID}:a1`, 'teams')
        expect(handleTeamsActivity).not.toHaveBeenCalled()
        await afterwards()
        expect(handleTeamsActivity).toHaveBeenCalledTimes(1)
        expect(markDeliveryProcessed).toHaveBeenCalledTimes(1)
    })

    it('refuses a token Microsoft did not make for this bot', async () => {
        vi.mocked(isFromMicrosoft).mockResolvedValueOnce(false)
        expect((await send(message)).status).toBe(401)
        expect(claimNewDelivery).not.toHaveBeenCalled()
    })

    it('refuses another organization, even with a good token', async () => {
        expect((await send({ ...message, conversation: { ...message.conversation, tenantId: 'globex' } })).status).toBe(403)
        expect((await send({ ...message, type: 'invoke', name: 'adaptiveCard/action', conversation: { ...message.conversation, tenantId: 'globex' } })).status).toBe(403)
        expect(handleTeamsCardClick).not.toHaveBeenCalled()
        expect(after).not.toHaveBeenCalled()
    })

    it('knows no coworker by an address it did not give', async () => {
        expect((await send(message, 'nope')).status).toBe(404)
        expect((await send(message, '0b6c1f8e-1111-4222-8333-444455550000')).status).toBe(404)
        expect((await send('not json')).status).toBe(400)
    })

    it('keeps no trace of a message of a channel that is not for it', async () => {
        vi.mocked(mayBeForCoworker).mockResolvedValueOnce(false)
        await send(message)
        await send({ ...message, type: 'messageReaction' })
        expect(claimNewDelivery).not.toHaveBeenCalled()
    })

    it('drops a message Teams sends again, and gives back one it could not handle', async () => {
        vi.mocked(claimNewDelivery).mockResolvedValueOnce(false)
        expect(await (await send(message)).json()).toEqual({ duplicate: true })
        expect(after).not.toHaveBeenCalled()
        vi.mocked(handleTeamsActivity).mockRejectedValueOnce(new Error('database down'))
        await send(message)
        await afterwards()
        expect(releaseDelivery).toHaveBeenCalledTimes(1)
        expect(markDeliveryProcessed).not.toHaveBeenCalled()
    })

    it('answers a click on a card in the response itself', async () => {
        const res = await send({ ...message, type: 'invoke', name: 'adaptiveCard/action' })
        expect(await res.json()).toEqual({ statusCode: 200, type: 'message', value: 'ok' })
        expect(claimNewDelivery).not.toHaveBeenCalled()
    })

    it('says nothing for a coworker taken out of Teams', async () => {
        connected('deleted')
        expect((await send(message)).status).toBe(200)
        expect(claimNewDelivery).not.toHaveBeenCalled()
    })
})
