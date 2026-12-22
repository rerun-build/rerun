import { act, renderHook, waitFor } from '@testing-library/react-native'
import * as SecureStore from 'expo-secure-store'
import { AppState, type AppStateStatus } from 'react-native'

import type { SignInStep } from '@/components/auth/SignInFlow'
import { forgetOpenSignup, signupStepOf, useSignupFunnel } from '@/components/auth/useSignupFunnel'
import { track } from '@/lib/analytics'

jest.mock('expo-secure-store', () => {
    const store = new Map<string, string>()
    return {
        AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
        store,
        getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
        setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
        deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
    }
})
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), posthog: { flush: jest.fn(async () => {}) } }))

const authListeners: ((event: string, session: object | null) => void)[] = []
jest.mock('@/auth/supabase', () => ({
    supabase: {
        auth: {
            onAuthStateChange: (listener: (event: string, session: object | null) => void) => {
                authListeners.push(listener)
                return { data: { subscription: { unsubscribe: jest.fn() } } }
            },
        },
    },
}))

const store = (SecureStore as unknown as { store: Map<string, string> }).store
const OPEN_SIGNUP_KEY = 'rerun.signup.open'
let appStateListeners: ((state: AppStateStatus) => void)[] = []

const START: SignInStep = { name: 'start' }
const PHONE_CODE: SignInStep = { name: 'code', method: 'phone', channel: 'sms' }

const abandons = () => jest.mocked(track).mock.calls.filter(([event]) => event === 'signup_abandoned')

async function mount(step: SignInStep = START, thinking = false) {
    const hook = await renderHook(({ step, thinking }: { step: SignInStep; thinking: boolean }) => useSignupFunnel(step, thinking), { initialProps: { step, thinking } })
    await waitFor(() => expect(store.has(OPEN_SIGNUP_KEY)).toBe(true))
    return hook
}

async function goBackground() {
    await act(async () => appStateListeners.forEach(listener => listener('background')))
}

beforeEach(() => {
    jest.clearAllMocks()
    store.clear()
    authListeners.length = 0
    appStateListeners = []
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
        appStateListeners.push(listener as (state: AppStateStatus) => void)
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
    })
})

describe('signupStepOf', () => {
    it('names the step like the web', () => {
        expect(signupStepOf(START, 'email')).toBe('phone')
        expect(signupStepOf({ name: 'email' }, 'phone')).toBe('email')
        expect(signupStepOf(PHONE_CODE, 'phone')).toBe('phone_code')
        expect(signupStepOf({ name: 'code', method: 'email' }, 'email')).toBe('email_code')
        expect(signupStepOf({ name: 'server' }, 'email')).toBe('email')
    })
})

describe('useSignupFunnel', () => {
    it('opens a signup on the sign-in screen', async () => {
        await mount()
        expect(track).toHaveBeenCalledWith('signup_started', { surface: 'auth_page' })
    })

    it('counts going to the background before a code is out as giving up, once', async () => {
        await mount()
        await goBackground()
        await goBackground()
        expect(abandons()).toEqual([['signup_abandoned', expect.objectContaining({ surface: 'auth_page', last_step: 'phone', trigger: 'tab_hidden' })]])
        expect(store.has(OPEN_SIGNUP_KEY)).toBe(false)
    })

    it('lets the person read their code in another app', async () => {
        await mount(PHONE_CODE)
        await goBackground()
        expect(abandons()).toEqual([])
        expect(store.has(OPEN_SIGNUP_KEY)).toBe(true)
    })

    it('reports a signup the app was closed on as left, at the next sign-in screen', async () => {
        const first = await mount(PHONE_CODE)
        await goBackground()
        await first.unmount()

        await mount()
        expect(abandons()).toEqual([['signup_abandoned', expect.objectContaining({ last_step: 'phone_code', trigger: 'page_left' })]])
    })

    it('never gives up a signup that opened a session', async () => {
        await mount()
        await act(async () => authListeners.forEach(listener => listener('SIGNED_IN', {})))
        await goBackground()
        expect(abandons()).toEqual([])
        expect(store.has(OPEN_SIGNUP_KEY)).toBe(false)
    })

    it('keeps the signup open when the screen opens on a session a sign-out is still dropping', async () => {
        await mount()
        await act(async () => authListeners.forEach(listener => listener('INITIAL_SESSION', {})))
        await goBackground()
        expect(abandons()).toEqual([['signup_abandoned', expect.objectContaining({ last_step: 'phone', trigger: 'tab_hidden' })]])
    })

    it('never reports a signup left for another server as left', async () => {
        const first = await mount(PHONE_CODE)
        await goBackground()
        await forgetOpenSignup()
        await first.unmount()

        await renderHook(() => useSignupFunnel(START, false))
        await waitFor(() => expect(store.has(OPEN_SIGNUP_KEY)).toBe(true))
        expect(abandons()).toEqual([])
    })

    it('never gives up while Apple, Google or a passkey has the screen', async () => {
        await mount(START, true)
        await goBackground()
        expect(abandons()).toEqual([])
    })
})
