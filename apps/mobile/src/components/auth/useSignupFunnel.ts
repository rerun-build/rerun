import { abandonTrigger, signupStep, type SignupAbandonTrigger, type SignupStep } from '@rerun/analytics'
import { bestEffort } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'

import { KEYCHAIN } from '@/auth/secure-storage'
import { supabase } from '@/auth/supabase'
import type { SignInStep } from '@/components/auth/SignInFlow'
import { posthog, track } from '@/lib/analytics'

// The web's surface: `platform` already tells the phone apart.
const SURFACE = 'auth_page'
const OPEN_SIGNUP_KEY = 'rerun.signup.open'
// A signup found open a day later says more about a phone left alone than about the signup.
const STALE_MS = 24 * 60 * 60 * 1000

// `seenAt`: the last moment the sign-in screen was known to be in front of the person.
type OpenSignup = { startedAt: number; step: SignupStep; seenAt: number }

const SIGNUP_STEPS: readonly SignupStep[] = ['phone', 'phone_code', 'email', 'email_code']

function readOpenSignup(raw: string | null): OpenSignup | null {
    if (!raw) return null
    try {
        const open = JSON.parse(raw) as Partial<OpenSignup>
        if (typeof open.startedAt !== 'number' || typeof open.seenAt !== 'number' || !SIGNUP_STEPS.includes(open.step as SignupStep)) return null
        return open as OpenSignup
    } catch {
        return null
    }
}

// The first screen leads with the phone number. The own-hub step names no method: the one before stays.
export function signupStepOf(step: SignInStep, previous: SignupStep): SignupStep {
    if (step.name === 'code') return signupStep(step.method, true)
    if (step.name === 'email') return 'email'
    if (step.name === 'start' || step.name === 'phone') return 'phone'
    return previous
}

function reportAbandon(trigger: SignupAbandonTrigger, open: OpenSignup) {
    track('signup_abandoned', { surface: SURFACE, last_step: open.step, trigger, seconds_spent: Math.round((open.seenAt - open.startedAt) / 1000) })
}

// `stored`: the signup left open by an earlier launch has been read, so this one may take its place.
type Funnel = { startedAt: number; step: SignupStep; stored: boolean; finished: boolean; thinking: boolean }

function openSignupOf(funnel: Funnel): OpenSignup {
    return { startedAt: funnel.startedAt, step: funnel.step, seenAt: Date.now() }
}

function keepOpen(funnel: Funnel) {
    if (!funnel.stored || funnel.finished) return
    bestEffort(SecureStore.setItemAsync(OPEN_SIGNUP_KEY, JSON.stringify(openSignupOf(funnel)), KEYCHAIN), 'mobile.signupFunnel.save')
}

function close(funnel: Funnel) {
    funnel.finished = true
    bestEffort(SecureStore.deleteItemAsync(OPEN_SIGNUP_KEY), 'mobile.signupFunnel.forget')
}

// Before the app relaunches itself on another server: the person goes on there, they did not leave.
export async function forgetOpenSignup() {
    await SecureStore.deleteItemAsync(OPEN_SIGNUP_KEY).catch(error => console.warn('[signup] the open signup was not forgotten', error))
}

async function reportLeftOpen(funnel: Funnel, mounted: () => boolean) {
    const previous = readOpenSignup(await SecureStore.getItemAsync(OPEN_SIGNUP_KEY))
    if (previous && Date.now() - previous.seenAt < STALE_MS) reportAbandon('page_left', previous)
    if (!mounted()) return
    funnel.stored = true
    keepOpen(funnel)
}

// The web's signup funnel on the phone. Going to the background before a code is out is giving up,
// as a hidden tab is; with a code out it is how the person reads it. An app closed there never says
// so: the signup is kept open on the phone, and the next sign-in screen reports it as left. Nothing is
// given up while a sign-in with Apple, Google or a passkey has the screen.
export function useSignupFunnel(step: SignInStep, thinking: boolean) {
    const funnel = useRef<Funnel>({ startedAt: 0, step: signupStepOf(step, 'phone'), stored: false, finished: false, thinking })

    useEffect(() => {
        funnel.current.thinking = thinking
    }, [thinking])

    useEffect(() => {
        const state = funnel.current
        state.startedAt = Date.now()
        track('signup_started', { surface: SURFACE })
        let mounted = true
        bestEffort(reportLeftOpen(state, () => mounted), 'mobile.signupFunnel.leftOpen')

        // Only a session opened here: the first event a listener gets still carries the session a
        // sign-out is busy dropping.
        const { data } = supabase.auth.onAuthStateChange(event => {
            if (event === 'SIGNED_IN') close(state)
        })
        const appState = AppState.addEventListener('change', next => {
            if (next !== 'background' || state.finished || state.thinking) return
            const trigger = abandonTrigger('hidden', state.step)
            if (!trigger) return keepOpen(state)
            close(state)
            reportAbandon(trigger, openSignupOf(state))
            bestEffort(posthog.flush(), 'mobile.signupFunnel.flush')
        })
        return () => {
            mounted = false
            data.subscription.unsubscribe()
            appState.remove()
        }
    }, [])

    useEffect(() => {
        funnel.current.step = signupStepOf(step, funnel.current.step)
        keepOpen(funnel.current)
    }, [step])
}
