import { bestEffort, looksLikeEmail, reachableChannels, type PhoneChannel } from '@rerun/contracts'
import { formatDuration } from '@rerun/i18n/format'
import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { useSignInFlow } from '@/components/auth/SignInFlow'
import { signInWithApple } from '@/auth/apple'
import { passkeyDomain, signInWithPasskeyAlone } from '@/auth/second-step'
import { signInWithGoogle } from '@/auth/google'
import { SignInError } from '@/auth/sign-in'
import { fetchClientConfig } from '@/api/client-config'
import { sendTrackedEmailCode, sendTrackedPhoneCode } from '@/components/auth/code-send'
import { track } from '@/lib/analytics'
import { isPossibleNumber } from '@/lib/phone'
import { onCustomServer } from '@/config/environment'

const SEND_BY_KEYS = { whatsapp: 'phone.sendByWhatsapp', sms: 'phone.sendBySms' } as const

export function useChannelLabel(): (channel: PhoneChannel) => string {
    const t = useTranslations('mobileAuth')
    return channel => t(SEND_BY_KEYS[channel])
}

const REASON_KEYS = { network: 'errors.offline', generic: 'errors.generic', session: 'errors.session', apple: 'errors.apple', google: 'errors.google' } as const

const PHONE_WAIT_KEYS = { too_many: 'errors.phone.tooManyCodesWait', too_many_tries: 'errors.phone.tooManyTriesWait' } as const

// The sentence of a failed sign-in in the app's language. A refusal of the hub the app has no sentence
// for yet keeps the hub's own words.
export function useSignInErrorText(): (failure: unknown) => string {
    const t = useTranslations('mobileAuth')
    const locale = useLocale()
    return failure => {
        if (!(failure instanceof SignInError)) return t('errors.generic')
        if (Object.hasOwn(REASON_KEYS, failure.reason)) return t(REASON_KEYS[failure.reason as keyof typeof REASON_KEYS])
        if (failure.method === 'phone' && failure.retryAfterSeconds && Object.hasOwn(PHONE_WAIT_KEYS, failure.reason)) {
            return t(PHONE_WAIT_KEYS[failure.reason as keyof typeof PHONE_WAIT_KEYS], { wait: formatDuration(failure.retryAfterSeconds * 1000, locale) })
        }
        if (!failure.method) return failure.message
        const key = `errors.${failure.method}.${failure.reason}` as Parameters<typeof t>[0]
        return t.has(key) ? t(key) : failure.message
    }
}

// The phone number leads: it signs into the account that holds it, or creates one.
export function usePhoneCode() {
    const { country, phone, goTo, setThinking } = useSignInFlow()
    const t = useTranslations('mobileAuth')
    const errorText = useSignInErrorText()
    const [sending, setSending] = useState<PhoneChannel | null>(null)
    const [error, setError] = useState<string | null>(null)
    const channels = reachableChannels(country, 'verify')

    const send = async (channel: PhoneChannel) => {
        if (!isPossibleNumber(phone, country)) return setError(t('errors.phone.invalid_number'))
        track('signup_method_selected', { method: 'phone' })
        setSending(channel)
        setThinking(true)
        setError(null)
        try {
            const sentBy = await sendTrackedPhoneCode({ phone, country, channel })
            goTo({ name: 'code', method: 'phone', channel: sentBy })
        } catch (failure) {
            // Back from the code step within the minute: the code already sent is still the one to type.
            if (failure instanceof SignInError && failure.reason === 'too_soon') {
                goTo({ name: 'code', method: 'phone', channel, resendIn: failure.retryAfterSeconds ?? 0 })
                return
            }
            setError(errorText(failure))
        } finally {
            setSending(null)
            setThinking(false)
        }
    }

    return { channels, send, sending, error, clearError: () => setError(null) }
}

// `forgotPassword`: the code then goes with a new password rather than open the session itself.
export function useEmailCode({ forgotPassword = false }: { forgotPassword?: boolean } = {}) {
    const { email, goTo, setThinking } = useSignInFlow()
    const t = useTranslations('mobileAuth')
    const errorText = useSignInErrorText()
    const [sending, setSending] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const send = async () => {
        if (!looksLikeEmail(email)) return setError(t('errors.email.invalid_email'))
        track('signup_method_selected', { method: 'email' })
        setSending(true)
        setThinking(true)
        setError(null)
        try {
            await sendTrackedEmailCode(email.trim())
            goTo({ name: 'code', method: 'email', forgotPassword })
        } catch (failure) {
            setError(errorText(failure))
        } finally {
            setSending(false)
            setThinking(false)
        }
    }

    return { send, sending, error, clearError: () => setError(null) }
}

// Only an organization's server offers a password, and only while it allows one: read each time the step
// opens, never kept from when the server was connected. Nothing shows until the server answers.
export function usePasswordOffered(): boolean {
    const [offered, setOffered] = useState(false)
    useEffect(() => {
        if (!onCustomServer) return
        let live = true
        bestEffort(
            fetchClientConfig().then(config => live && setOffered(config.signIn?.password === true)),
            'mobile.signIn.passwordOffered',
        )
        return () => {
            live = false
        }
    }, [])
    return offered
}

// Once the session opens, the root layout swaps the sign-in screens for the app on its own.
export function useOAuthSignIn() {
    const { setThinking } = useSignInFlow()
    const errorText = useSignInErrorText()
    const [signingIn, setSigningIn] = useState<'apple' | 'google' | null>(null)
    const [error, setError] = useState<string | null>(null)

    const continueWith = async (method: 'apple' | 'google') => {
        if (signingIn) return
        track('signup_method_selected', { method })
        setSigningIn(method)
        setThinking(true)
        setError(null)
        try {
            await (method === 'apple' ? signInWithApple() : signInWithGoogle())
        } catch (failure) {
            setError(errorText(failure))
        } finally {
            setSigningIn(null)
            setThinking(false)
        }
    }

    return { continueWith, signingIn, error }
}

// A passkey alone opens an account with two-step verification, both steps at once. Offered only where
// this build may use passkeys (Rerun Cloud's hubs, with the native module): elsewhere nothing shows.
export function usePasskeySignIn() {
    const { setThinking } = useSignInFlow()
    const t = useTranslations('mobileAuth')
    const [offered] = useState(() => passkeyDomain() !== null)
    const [signingIn, setSigningIn] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const signIn = async () => {
        if (signingIn) return
        setSigningIn(true)
        setThinking(true)
        setError(null)
        try {
            const outcome = await signInWithPasskeyAlone()
            if (outcome === 'refused') setError(t('errors.passkey.refused'))
            else if (outcome === 'too_many') setError(t('errors.passkey.too_many'))
            else if (outcome === 'failed') setError(t('errors.generic'))
        } finally {
            setSigningIn(false)
            setThinking(false)
        }
    }

    return { offered, signIn, signingIn, error }
}
