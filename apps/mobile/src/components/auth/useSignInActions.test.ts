import { renderHook } from '@testing-library/react-native'

import { SignInError } from '@/auth/sign-in'
import { useSignInErrorText } from '@/components/auth/useSignInActions'

jest.mock('@/auth/supabase', () => ({ supabase: { auth: {} } }))
jest.mock('@/auth/apple', () => ({ signInWithApple: jest.fn() }))
jest.mock('@/auth/google', () => ({ signInWithGoogle: jest.fn() }))
jest.mock('@/auth/second-step', () => ({ passkeyDomain: () => null, signInWithPasskeyAlone: jest.fn() }))
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }))

const refusal = (reason: string, retryAfterSeconds?: number) => new SignInError('Too many codes requested for this number. Try again later.', reason, retryAfterSeconds, 'phone')

describe('useSignInErrorText', () => {
    it('says too many tries, not too many codes, and how long to wait', async () => {
        const { result } = await renderHook(() => useSignInErrorText())
        expect(result.current(refusal('too_many_tries', 900))).toBe('Too many tries for this number. Wait up to 15 min, or go back and sign in another way.')
    })

    it('says how long to wait once too many codes were sent', async () => {
        const { result } = await renderHook(() => useSignInErrorText())
        expect(result.current(refusal('too_many', 2400))).toBe('Too many codes requested for this number. Try again in 40 min, or sign in another way.')
    })

    it('has a sentence for each refusal of a password', async () => {
        const { result } = await renderHook(() => useSignInErrorText())
        expect(result.current(new SignInError('Wrong email or password.', 'wrong_password', undefined, 'password'))).toBe('Wrong email or password.')
        expect(result.current(new SignInError('This code is wrong or has expired.', 'wrong_code', undefined, 'password'))).toBe('This code is wrong or has expired. Go back and ask for a new one.')
    })

    it('keeps the sentence without a wait when the hub gives none', async () => {
        const { result } = await renderHook(() => useSignInErrorText())
        expect(result.current(refusal('too_many'))).toBe('Too many codes requested for this number. Try again later.')
        expect(result.current(refusal('too_many_tries'))).toBe('Too many tries for this number. Wait a few minutes, or go back and sign in another way.')
    })
})
