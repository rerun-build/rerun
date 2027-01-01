import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// How every email of the service goes out: what reaches Resend, what a send error gives back, and
// what is logged where no Resend key is set, on the production mailer and elsewhere.
const mailer = vi.hoisted(() => ({ send: vi.fn(), connected: true, production: false }))
// The senders are pinned: the shell's RESEND_FROM and RESEND_REPLY_TO, and a checkout without cloud/
// (whose default sender is Resend's test address), would otherwise change every snapshot.
vi.mock('@/lib/email/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/email/client')>()),
    TRANSACTIONAL_FROM: 'Rerun <hey@notifications.rerun.build>',
    REPLY_TO: 'help@rerun.build',
    getResendClient: () => (mailer.connected ? { emails: { send: mailer.send } } : null),
    get IS_PRODUCTION_MAILER() {
        return mailer.production
    },
}))

import {
    sendAccountSignedOutEmail,
    sendBudgetExhaustedEmail,
    sendExpertHireRequestEmail,
    sendLifetimeCodeEmail,
    sendMachineDiskEmail,
    sendNotificationEmail,
    sendOrganizationBillingEmail,
    sendOrganizationCreditOutEmail,
    sendOrganizationTeamInviteEmail,
    sendPartnerOfferEmail,
    sendPublishedAccessCodeEmail,
    sendRunAlertEmail,
    sendSignInCodeEmail,
    sendWorkspaceInviteEmail,
    type SendEmailResult,
} from './email.service'

const AGENCY: Brand = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', iconUrl: 'https://cdn.example/icon.png', supportEmail: 'help@nordlys.no' }
const TO = 'ada@acme.com'
const UNSUBSCRIBE = 'https://app.example/unsubscribe?token=t'

const EMAILS: [string, () => Promise<SendEmailResult>][] = [
    ['notification', () => sendNotificationEmail({ to: TO, kind: 'question', agentName: 'Atlas', message: 'Which one?', unsubscribeUrl: UNSUBSCRIBE, brand: AGENCY })],
    ['budget exhausted', () => sendBudgetExhaustedEmail({ to: TO, workspaceName: 'Acme', creditsUrl: 'https://app.example/?billing=1', unsubscribeUrl: UNSUBSCRIBE })],
    ['machine disk', () => sendMachineDiskEmail({ to: TO, workspaceName: 'Acme', percent: '92%', usedGb: '19', totalGb: '20', billingUrl: 'https://app.agency.test/?billing=storage', unsubscribeUrl: UNSUBSCRIBE, brand: AGENCY })],
    ['run alert', () => sendRunAlertEmail({ to: TO, kind: 'failures', sentence: '3 runs failed in the last 24 hours.', url: 'https://app.example/?notification=1', unsubscribeUrl: UNSUBSCRIBE, brand: AGENCY })],
    ['organization credit out', () => sendOrganizationCreditOutEmail({ to: TO, workspaceName: 'Acme', consoleUrl: 'https://app.example/organization', locale: 'en', brand: AGENCY })],
    ['organization billing', () => sendOrganizationBillingEmail({ to: TO, kind: 'paymentFailed', organizationName: 'Nordlys', actionUrl: 'https://app.example/organization/billing' })],
    ['organization team invite', () => sendOrganizationTeamInviteEmail({ to: TO, organizationName: 'Nordlys', inviterName: 'Lea Martin', inviteUrl: 'https://app.example/organization/invite/x', brand: AGENCY })],
    ['expert hire request', () => sendExpertHireRequestEmail({ to: TO, expertName: 'Studio Nova', visitorName: 'Grace', visitorEmail: 'grace@acme.com', message: 'Can you help us?' })],
    ['account signed out', () => sendAccountSignedOutEmail({ to: TO, kind: 'subscription', account: 'Claude', coworkers: ['Atlas'], workspaceName: 'Acme', reconnectUrl: 'https://app.example/?reconnect=1', unsubscribeUrl: UNSUBSCRIBE, brand: AGENCY })],
    ['workspace invite', () => sendWorkspaceInviteEmail({ to: TO, workspaceName: 'Acme', inviteUrl: 'https://app.example/invite/x', brand: AGENCY })],
    ['published access code', () => sendPublishedAccessCodeEmail({ to: TO, code: '123456', workspaceName: 'Acme', pageTitle: 'Report', expiresInMinutes: 10, brand: AGENCY })],
    ['lifetime code', () => sendLifetimeCodeEmail({ to: TO, code: 'LIFE-123' })],
    ['partner offer', () => sendPartnerOfferEmail({ to: TO, partner: 'JoinSecret', months: 3, claimUrl: 'https://app.example/offer/claim?t=x' })],
    ['sign-in code', () => sendSignInCodeEmail({ to: TO, code: '654321', expiresInMinutes: 15, brand: AGENCY })],
]

const logs = { warn: vi.spyOn(console, 'warn'), error: vi.spyOn(console, 'error') }

beforeEach(() => {
    vi.stubEnv('EMAIL_REDIRECT_TO', '')
    vi.stubEnv('ORGANIZATION_EMAIL_FROM_DOMAIN', '')
    mailer.connected = true
    mailer.production = false
    mailer.send.mockReset().mockResolvedValue({ data: { id: 'email_1' }, error: null })
    logs.warn.mockReset().mockImplementation(() => {})
    logs.error.mockReset().mockImplementation(() => {})
})

afterEach(() => {
    vi.unstubAllEnvs()
})

const logged = () => ({ warn: logs.warn.mock.calls, error: logs.error.mock.calls })

describe('the delivery of every email', () => {
    it.each(EMAILS)('sends %s once, to Resend', async (_name, sendEmail) => {
        const result = await sendEmail()
        expect(mailer.send).toHaveBeenCalledTimes(1)
        const [{ html, text, ...payload }] = mailer.send.mock.calls[0]
        expect(html).toEqual(expect.any(String))
        expect(text).toEqual(expect.any(String))
        expect({ payload, result, logged: logged() }).toMatchSnapshot()
    })

    it.each(EMAILS)('gives back the error of Resend on %s', async (_name, sendEmail) => {
        mailer.send.mockResolvedValue({ data: null, error: { message: 'rate limited' } })
        expect({ result: await sendEmail(), logged: logged() }).toMatchSnapshot()
    })

    it.each(EMAILS)('skips %s without a Resend key, outside the production mailer', async (_name, sendEmail) => {
        mailer.connected = false
        expect({ result: await sendEmail(), logged: logged() }).toMatchSnapshot()
        expect(mailer.send).not.toHaveBeenCalled()
    })

    it.each(EMAILS)('skips %s without a Resend key, on the production mailer', async (_name, sendEmail) => {
        mailer.connected = false
        mailer.production = true
        expect({ result: await sendEmail(), logged: logged() }).toMatchSnapshot()
        expect(mailer.send).not.toHaveBeenCalled()
    })
})
