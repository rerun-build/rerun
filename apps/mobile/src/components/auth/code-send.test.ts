import { sendEmailCode, sendPhoneCode, SignInError } from '@/auth/sign-in'
import { sendTrackedEmailCode, sendTrackedPhoneCode } from '@/components/auth/code-send'
import { track } from '@/lib/analytics'

jest.mock('@/lib/analytics', () => ({ track: jest.fn() }))
jest.mock('@/auth/sign-in', () => {
    const actual = jest.requireActual('@/auth/sign-in')
    return { SignInError: actual.SignInError, sendPhoneCode: jest.fn(), sendEmailCode: jest.fn() }
})
jest.mock('@/auth/supabase', () => ({ supabase: { auth: {} } }))

const request = { phone: '612345678', country: 'FR' as const, channel: 'whatsapp' as const }

beforeEach(() => jest.clearAllMocks())

describe('sendTrackedPhoneCode', () => {
    it('reports the channel the code actually went by', async () => {
        jest.mocked(sendPhoneCode).mockResolvedValue('sms')
        await expect(sendTrackedPhoneCode(request)).resolves.toBe('sms')
        expect(track).toHaveBeenCalledWith('phone_verification_sent', { channel: 'sms', context: 'sign_in' })
    })

    it('reports a refusal under its reason, a code held back included, and still throws it', async () => {
        const refusal = new SignInError('Wait a minute.', 'too_soon', 42, 'phone')
        jest.mocked(sendPhoneCode).mockRejectedValue(refusal)
        await expect(sendTrackedPhoneCode(request)).rejects.toBe(refusal)
        expect(track).toHaveBeenCalledWith('phone_verification_failed', { channel: 'whatsapp', context: 'sign_in', country: 'FR', reason: 'too_soon' })
    })

    it('reports a call that broke as a client error, its message cut short', async () => {
        jest.mocked(sendPhoneCode).mockRejectedValue(new Error('x'.repeat(300)))
        await expect(sendTrackedPhoneCode(request)).rejects.toThrow()
        expect(track).toHaveBeenCalledWith('phone_verification_failed', expect.objectContaining({ reason: 'client_error', message: 'x'.repeat(200) }))
    })
})

describe('sendTrackedEmailCode', () => {
    it('reports a code sent', async () => {
        jest.mocked(sendEmailCode).mockResolvedValue()
        await sendTrackedEmailCode('a@b.co')
        expect(track).toHaveBeenCalledWith('email_verification_sent', {})
    })

    it('reports a refusal under its reason', async () => {
        jest.mocked(sendEmailCode).mockRejectedValue(new SignInError('Too many codes.', 'rate_limited', undefined, 'email'))
        await expect(sendTrackedEmailCode('a@b.co')).rejects.toThrow()
        expect(track).toHaveBeenCalledWith('email_verification_failed', { reason: 'rate_limited' })
    })
})
