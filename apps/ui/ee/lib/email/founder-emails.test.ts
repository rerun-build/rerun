import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sendFounderNoteEmail, sendTrustpilotInviteEmail } from './lifecycle-emails'

const { send, founder } = vi.hoisted(() => ({
    send: vi.fn(),
    founder: { sender: null as { address: string; names: { en: string; fr: string } } | null },
}))

vi.mock('@rerun/cloud/senders', async importOriginal => ({
    ...(await importOriginal<typeof import('@rerun/cloud/senders')>()),
    get FOUNDER_SENDER() {
        return founder.sender
    },
}))
vi.mock('@/lib/email/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/email/client')>()), REPLY_TO: 'help@mail.test', getResendClient: () => ({ emails: { send } }) }))

const UNSUBSCRIBE = 'https://app.rerun.build/unsubscribe?token=t'
const ADA = { to: 'ada@example.com', unsubscribeUrl: UNSUBSCRIBE }

describe('the emails a founder writes', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubEnv('EMAIL_REDIRECT_TO', '')
        founder.sender = { address: 'theo@mail.test', names: { en: 'Théo from Rerun', fr: 'Théo de Rerun' } }
        send.mockResolvedValue({ data: { id: 'email_1' }, error: null })
    })

    it.each([
        ['founder note', () => sendFounderNoteEmail(ADA, { firstName: 'Ada', videoUrl: 'https://video.test' }), 'Quick question', 'https://video.test'],
        ['Trustpilot invitation', () => sendTrustpilotInviteEmail(ADA, { firstName: 'Ada', reviewUrl: 'https://review.test' }), 'A quick favor', 'https://review.test'],
    ])('sends the %s as plain text from him, answered by the help inbox, with a way out', async (_name, deliver, subject, link) => {
        await expect(deliver()).resolves.toEqual({ ok: true, id: 'email_1' })

        const [email] = send.mock.calls[0]
        expect(email).toMatchObject({ from: 'Théo from Rerun <theo@mail.test>', replyTo: 'help@mail.test', to: 'ada@example.com', subject, headers: { 'List-Unsubscribe': expect.stringContaining('token=t') } })
        expect(email).not.toHaveProperty('html')
        expect(email.text).toContain(link)
        expect(email.text).toContain(UNSUBSCRIBE)
    })

    it('signs in the language of the reader', async () => {
        await sendTrustpilotInviteEmail({ ...ADA, locale: 'fr' }, { firstName: 'Ada', reviewUrl: 'https://review.test' })

        expect(send.mock.calls[0][0]).toMatchObject({ from: 'Théo de Rerun <theo@mail.test>', subject: 'Un petit service' })
    })

    it('sends nothing where no founder writes', async () => {
        founder.sender = null

        await expect(sendTrustpilotInviteEmail(ADA, { firstName: 'Ada', reviewUrl: 'https://review.test' })).resolves.toMatchObject({ ok: false })
        expect(send).not.toHaveBeenCalled()
    })
})
