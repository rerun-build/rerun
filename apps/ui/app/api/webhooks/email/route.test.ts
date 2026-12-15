import { Webhook } from 'standardwebhooks'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const handled = vi.hoisted(() => ({ events: [] as unknown[], failed: false }))

vi.mock('@/app/api/_services/coworker-email-inbound.service', () => ({
    handleReceivedEmail: async (_supabase: unknown, event: unknown) => {
        handled.events.push(event)
        return { failed: handled.failed }
    },
}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))

const { POST } = await import('./route')

const SECRET = `whsec_${Buffer.from('a-secret-of-thirty-two-bytes-ok!').toString('base64')}`

// Signed as Resend (Svix) signs: the Standard Webhooks scheme under `svix-*` names.
function signed(payload: unknown, secret = SECRET): Request {
    const body = JSON.stringify(payload)
    const id = 'msg_1'
    const timestamp = new Date()
    const signature = new Webhook(secret).sign(id, timestamp, body)
    return new Request('http://hub/api/webhooks/email', { method: 'POST', body, headers: { 'svix-id': id, 'svix-timestamp': String(Math.floor(timestamp.getTime() / 1000)), 'svix-signature': signature } })
}

const RECEIVED = { type: 'email.received', created_at: '2026-12-15T10:00:00Z', data: { email_id: 'email-1', from: 'jane@acme.com', to: ['nora.k7f2@rerun.email'], cc: [], subject: 'Hi', attachments: [] } }

beforeEach(() => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', SECRET)
    handled.events.length = 0
    handled.failed = false
})

afterEach(() => vi.unstubAllEnvs())

describe('POST /api/webhooks/email', () => {
    it('hands a signed received mail to the coworkers it was sent to', async () => {
        const res = await POST(signed(RECEIVED))
        expect(res.status).toBe(200)
        expect(handled.events).toEqual([expect.objectContaining({ email_id: 'email-1', to: ['nora.k7f2@rerun.email'] })])
    })

    it('refuses a mail signed with another secret', async () => {
        const res = await POST(signed(RECEIVED, `whsec_${Buffer.from('another-secret-of-thirty-two-by!').toString('base64')}`))
        expect(res.status).toBe(400)
        expect(handled.events).toHaveLength(0)
    })

    it('answers an error so Resend delivers again when a coworker was not reached', async () => {
        handled.failed = true
        expect((await POST(signed(RECEIVED))).status).toBe(500)
    })

    it('takes any other event without doing anything', async () => {
        expect((await POST(signed({ type: 'email.delivered', data: { email_id: 'x' } }))).status).toBe(200)
        expect(handled.events).toHaveLength(0)
    })
})
