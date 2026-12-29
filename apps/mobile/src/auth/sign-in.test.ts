import { ApiError } from '@/api/client'
import { resetPassword, sendEmailCode, sendPhoneCode, signInWithPassword, signInWithPhone, SignInError } from '@/auth/sign-in'

const mockApi = jest.fn()
jest.mock('@/api/client', () => {
    const actual = jest.requireActual('@/api/client')
    return { ...actual, hub: actual.createHubClient((...args: unknown[]) => mockApi(...args)) }
})
const mockSetSession = jest.fn()
const mockSignInWithOtp = jest.fn()
jest.mock('@/auth/supabase', () => ({ supabase: { auth: { setSession: (...args: unknown[]) => mockSetSession(...args), signInWithOtp: (...args: unknown[]) => mockSignInWithOtp(...args) } } }))

const REQUEST = { phone: '06 12 34 56 78', country: 'FR', channel: 'whatsapp' as const }

describe('sign-in calls', () => {
    beforeEach(() => {
        mockApi.mockReset()
        mockSetSession.mockReset()
        mockSignInWithOtp.mockReset()
        mockSetSession.mockResolvedValue({ error: null })
        mockSignInWithOtp.mockResolvedValue({ error: null })
    })

    it('returns the channel the code really went by', async () => {
        mockApi.mockResolvedValue({ channel: 'sms' })
        expect(await sendPhoneCode(REQUEST)).toBe('sms')
        expect(mockApi).toHaveBeenCalledWith('/api/v1/auth/phone/code', { method: 'POST', body: REQUEST })
    })

    it('shows the message of a refusal and keeps its wait', async () => {
        mockApi.mockRejectedValue(new ApiError(429, 'A code is already on its way.', { error: 'A code is already on its way.', reason: 'too_soon', retryAfterSeconds: 42 }))
        await expect(sendPhoneCode(REQUEST)).rejects.toMatchObject({ message: 'A code is already on its way.', reason: 'too_soon', retryAfterSeconds: 42 })
    })

    it('reads a failure without a refusal body as a connection problem', async () => {
        mockApi.mockRejectedValue(new TypeError('Network request failed'))
        await expect(sendPhoneCode(REQUEST)).rejects.toBeInstanceOf(SignInError)
        await expect(sendPhoneCode(REQUEST)).rejects.toMatchObject({ reason: 'network' })
    })

    it('reads a 400 without a refusal as what was typed, never as a connection problem', async () => {
        mockApi.mockRejectedValue(new ApiError(400, 'Invalid request', { error: 'Invalid request', issues: [] }))
        await expect(sendPhoneCode(REQUEST)).rejects.toMatchObject({ reason: 'invalid_number', method: 'phone' })
        await expect(sendEmailCode('grace at atelier-nord')).rejects.toMatchObject({ reason: 'invalid_email', method: 'email' })
        expect(mockSignInWithOtp).not.toHaveBeenCalled()
    })

    it('reads an answer this build cannot read as a failure of the hub, never as a connection problem', async () => {
        mockApi.mockResolvedValue({ channel: 'pigeon' })
        await expect(sendPhoneCode(REQUEST)).rejects.toMatchObject({ reason: 'generic' })
        mockApi.mockResolvedValue({ sent: true })
        await expect(sendEmailCode('grace@atelier-nord.fr')).rejects.toMatchObject({ reason: 'generic' })
        expect(mockSignInWithOtp).not.toHaveBeenCalled()
    })

    it('reads any other answer of the hub without a refusal as a failure of its own', async () => {
        mockApi.mockRejectedValue(new ApiError(500, 'Internal error', { error: 'Internal error' }))
        await expect(sendPhoneCode(REQUEST)).rejects.toMatchObject({ reason: 'generic' })
    })

    it('tells too many tries at a code apart from too many codes sent, and keeps the wait of each', async () => {
        const refusal = (retryAfterSeconds: number) => new ApiError(429, 'Too many', { error: 'Too many codes requested for this number. Try again later.', reason: 'too_many', retryAfterSeconds })
        mockApi.mockRejectedValue(refusal(900))
        await expect(signInWithPhone(REQUEST, '123456')).rejects.toMatchObject({ reason: 'too_many_tries', method: 'phone', retryAfterSeconds: 900 })
        mockApi.mockRejectedValue(refusal(2400))
        await expect(sendPhoneCode(REQUEST)).rejects.toMatchObject({ reason: 'too_many', method: 'phone', retryAfterSeconds: 2400 })
        expect(mockSetSession).not.toHaveBeenCalled()
    })

    it('opens the session the hub handed back', async () => {
        mockApi.mockResolvedValue({ created: true, session: { accessToken: 'access', refreshToken: 'refresh' } })
        expect(await signInWithPhone(REQUEST, '123456')).toBe(true)
        expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'access', refresh_token: 'refresh' })
    })

    it('asks Supabase for a code only when the hub did not mail one', async () => {
        mockApi.mockResolvedValue({ mailed: true })
        await sendEmailCode('ada@example.com')
        expect(mockSignInWithOtp).not.toHaveBeenCalled()

        mockApi.mockResolvedValue({ mailed: false })
        await sendEmailCode('ada@example.com')
        expect(mockSignInWithOtp).toHaveBeenCalledWith({ email: 'ada@example.com', options: { shouldCreateUser: false } })
    })

    it('opens the session of a password the hub accepted', async () => {
        mockApi.mockResolvedValue({ session: { accessToken: 'access', refreshToken: 'refresh' } })
        await signInWithPassword('ada@example.com', 'correct horse')
        expect(mockApi).toHaveBeenCalledWith('/api/v1/auth/password/session', { method: 'POST', body: { email: 'ada@example.com', password: 'correct horse' } })
        expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'access', refresh_token: 'refresh' })
    })

    it('reads a refused password as a wrong password, never as a connection problem', async () => {
        mockApi.mockRejectedValue(new ApiError(400, 'Wrong email or password.', { error: 'Wrong email or password.', reason: 'wrong_password' }))
        await expect(signInWithPassword('ada@example.com', 'guess')).rejects.toMatchObject({ reason: 'wrong_password', method: 'password' })
        mockApi.mockRejectedValue(new ApiError(400, 'Invalid request', { error: 'Invalid request', issues: [] }))
        await expect(signInWithPassword('ada@example.com', 'guess')).rejects.toMatchObject({ reason: 'wrong_password', method: 'password' })
        expect(mockSetSession).not.toHaveBeenCalled()
    })

    it('sends the code with the new password and opens the session only once the hub took both', async () => {
        mockApi.mockRejectedValueOnce(new ApiError(400, 'This code is wrong or has expired.', { error: 'This code is wrong or has expired.', reason: 'wrong_code' }))
        await expect(resetPassword('ada@example.com', '123456', 'correct horse')).rejects.toMatchObject({ reason: 'wrong_code', method: 'password' })
        expect(mockSetSession).not.toHaveBeenCalled()

        mockApi.mockResolvedValue({ saved: true, session: { accessToken: 'access', refreshToken: 'refresh' } })
        expect(await resetPassword('ada@example.com', '123456', 'correct horse')).toEqual({ notSaved: null })
        expect(mockApi).toHaveBeenLastCalledWith('/api/v1/auth/password/reset', { method: 'POST', body: { email: 'ada@example.com', code: '123456', password: 'correct horse' } })
        expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'access', refresh_token: 'refresh' })
    })

    it('opens the session of a code the hub took, and says why the password was not saved', async () => {
        mockApi.mockResolvedValue({ saved: false, reason: 'two_step', session: { accessToken: 'access', refreshToken: 'refresh' } })
        expect(await resetPassword('ada@example.com', '123456', 'correct horse')).toEqual({ notSaved: 'two_step' })
        expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'access', refresh_token: 'refresh' })
    })
})
