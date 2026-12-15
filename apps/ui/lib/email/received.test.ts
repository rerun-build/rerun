import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const { readReceivedEmail } = await import('./received')

// The shape `GET /emails/receiving/{id}` answered for a real mail on 15/12/2026.
const RECEIVED = {
    object: 'email',
    id: 'cd0cc1e0-806c-46df-9198-b59a664b7379',
    from: 'Jane Test <jane@acme.com>',
    to: ['nora.k7f2@rerun.email'],
    cc: null,
    reply_to: null,
    subject: 'Pipeline review',
    text: null,
    html: '<p>Can you join?</p>',
    message_id: '<m1@amazonses.com>',
    headers: { Date: '"2026-12-15T11:29:25.000Z"', References: '<m0@acme.com>', 'Received': ['from a', 'from b'] },
    authentication: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
}

beforeEach(() => vi.stubEnv('RESEND_API_KEY', 're_test'))
afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe('readReceivedEmail', () => {
    it('reads the headers as their values, and trusts the sender only on a DMARC pass', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json(RECEIVED)))
        const email = await readReceivedEmail(RECEIVED.id)
        expect(email).toMatchObject({ from: 'Jane Test <jane@acme.com>', cc: [], messageId: '<m1@amazonses.com>', senderVerified: true })
        expect(email.headers).toMatchObject({ date: '2026-12-15T11:29:25.000Z', references: '<m0@acme.com>', received: 'from a, from b' })

        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...RECEIVED, authentication: { spf: 'pass', dkim: 'pass', dmarc: 'fail' } })))
        expect((await readReceivedEmail(RECEIVED.id)).senderVerified).toBe(false)
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...RECEIVED, authentication: null })))
        expect((await readReceivedEmail(RECEIVED.id)).senderVerified).toBe(false)
    })

    it('says when Resend refuses', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })))
        await expect(readReceivedEmail('missing')).rejects.toThrow('Resend answered 404')
    })
})
