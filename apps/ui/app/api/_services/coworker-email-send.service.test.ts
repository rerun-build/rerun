import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ sent: [] as Array<Record<string, unknown>>, quota: true, address: 'nora.k7f2@rerun.email' as string | null, senderName: null as string | null, resend: true }))

vi.mock('server-only', () => ({}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: async () => ({ data: { name: 'Nora' } }) }))
vi.mock('@/lib/foreman/agent-row', () => ({ ensureForemanAgentRow: async () => 'agent-cos' }))
vi.mock('@/lib/apps/connections', () => ({ claimQuota: async () => state.quota }))
vi.mock('@/lib/email/coworker-address', () => ({ ensureCoworkerAddress: async () => (state.address ? { address: state.address, senderName: state.senderName, allowedSenders: [], unknownSenders: 'ask' } : null) }))
vi.mock('@/lib/email/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/email/client')>()),
    getResendClient: () =>
        state.resend
            ? {
                  emails: {
                      send: async (message: Record<string, unknown>) => {
                          state.sent.push(message)
                          return { data: { id: 'resend-1' }, error: null }
                      },
                  },
              }
            : null,
}))

const { sendCoworkerEmail } = await import('./coworker-email-send.service')

beforeEach(() => {
    state.sent.length = 0
    state.quota = true
    state.address = 'nora.k7f2@rerun.email'
    state.senderName = null
    state.resend = true
})

afterEach(() => vi.unstubAllEnvs())

describe('sendCoworkerEmail', () => {
    it('sends from the coworker’s own address, under its own name', async () => {
        const result = await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], cc: ['bob@acme.com'], subject: 'Notes', text: 'Here are the notes.' })
        expect(result).toEqual({ sent: true, id: 'resend-1', from: 'nora.k7f2@rerun.email', to: ['jane@acme.com'], cc: ['bob@acme.com'] })
        expect(state.sent[0]).toMatchObject({ from: '"Nora" <nora.k7f2@rerun.email>', to: ['jane@acme.com'], cc: ['bob@acme.com'], subject: 'Notes', text: 'Here are the notes.', headers: {} })
        expect(state.sent[0].html).toBeUndefined()
    })

    // RER-1488: an alert written as a formatted template, readable in a mail app that shows no HTML.
    it('sends an HTML mail with a plain text version made from it', async () => {
        const html = '<html><head><title>Status</title></head><body><h1 style="color:#16a34a">All sites up</h1><table><tr><td><b>acme.com</b></td><td>&#10003; up</td></tr></table><p><a href="https://status.acme.com">Status page</a></p></body></html>'
        await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'Status', html })
        expect(state.sent[0]).toMatchObject({ html, text: 'All sites up\nacme.com ✓ up\n\nStatus page (https://status.acme.com)' })
    })

    it('keeps the plain text version it is given beside the HTML', async () => {
        await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'Status', text: 'All up.', html: '<p>All <b>up</b>.</p>' })
        expect(state.sent[0]).toMatchObject({ text: 'All up.', html: '<p>All <b>up</b>.</p>' })
    })

    it('refuses a mail without a body', async () => {
        await expect(sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'x', text: '  ', html: '' })).rejects.toThrow('needs a body')
        expect(state.sent).toHaveLength(0)
    })

    it('signs with the name of the mail, else the name set for its address, else its own', async () => {
        await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'x', text: 'y', fromName: 'Acme "Status"\r\nBcc: all@evil.com' })
        state.senderName = 'Website Keeper'
        await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'x', text: 'y', fromName: '  ' })
        await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'x', text: 'y', fromName: 'Acme Status' })
        state.senderName = null
        await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'x', text: 'y' })
        expect(state.sent.map(message => message.from)).toEqual([
            '"Acme Status Bcc: all@evil.com" <nora.k7f2@rerun.email>',
            '"Website Keeper" <nora.k7f2@rerun.email>',
            '"Acme Status" <nora.k7f2@rerun.email>',
            '"Nora" <nora.k7f2@rerun.email>',
        ])
    })

    it('answers in the thread of the mail it received', async () => {
        await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'Pipeline review', text: 'I will join.', inReplyTo: '<m1@acme.com>', references: '<m0@acme.com> junk' })
        expect(state.sent[0]).toMatchObject({ subject: 'Re: Pipeline review', headers: { 'In-Reply-To': '<m1@acme.com>', References: '<m0@acme.com> <m1@acme.com>' } })
    })

    it('refuses a Message-ID that could carry another header', async () => {
        await expect(sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'x', text: 'y', inReplyTo: '<m1@acme.com>\r\nBcc: all@evil.com' })).rejects.toThrow('inReplyTo')
        expect(state.sent).toHaveLength(0)
    })

    it('holds to its recipients and daily limits, and says why', async () => {
        await expect(sendCoworkerEmail('agent-nora', 7, { to: Array.from({ length: 21 }, (_, i) => `p${i}@acme.com`), subject: 'x', text: 'y' })).rejects.toThrow('At most 20 recipients')
        state.quota = false
        await expect(sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], subject: 'x', text: 'y' })).rejects.toThrow('100 emails today')
        expect(state.sent).toHaveLength(0)
    })

    it('tells the coworker it has no address when mail is off', async () => {
        state.address = null
        await expect(sendCoworkerEmail('foreman', 7, { to: ['jane@acme.com'], subject: 'x', text: 'y' })).rejects.toThrow('no address to write from')
    })

    it('sends a copy of production to its one inbox', async () => {
        vi.stubEnv('EMAIL_REDIRECT_TO', 'qa@rerun.build')
        await sendCoworkerEmail('agent-nora', 7, { to: ['jane@acme.com'], cc: ['bob@acme.com'], subject: 'Notes', text: 'y' })
        expect(state.sent[0]).toMatchObject({ to: ['qa@rerun.build'], subject: '[staging → jane@acme.com] Notes' })
        expect(state.sent[0].cc).toBeUndefined()
    })
})
