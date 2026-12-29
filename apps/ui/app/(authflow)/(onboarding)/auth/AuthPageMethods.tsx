'use client'

import { AuthMethods } from '@/components/auth/AuthMethods'
import { OAuthSignInButton } from '@/components/auth/OAuthSignInButton'
import { PasskeySignInButton, usePasskeySignInOffered } from '@/components/auth/PasskeySignInButton'
import { PasswordSignInForm } from '@/components/auth/PasswordSignInForm'
import { PHONE_ENABLED } from '@rerun/cloud/phone'
import { PhoneSignIn } from '@rerun/cloud/phone.client'
import { useSignupFunnel } from '@/components/auth/useSignupFunnel'
import { ENABLED_OAUTH_PROVIDERS, OAUTH_PROVIDER_CONFIG, type OAuthProvider } from '@/lib/auth/oauth-providers'
import { oauthErrorCode, oauthRetryCopy, withoutOAuthError } from '@/lib/auth/oauth-error'
import { oauthProviderLeftFor } from '@/lib/auth/oauth-sign-in'
import { signupStep } from '@rerun/analytics'
import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { writeAuthReturnCookie } from '@/lib/auth/auth-return'
import { internalPath } from '@/lib/auth/internal-path'
import { routes } from '@/lib/routes'
import { useRouter, useSearchParams } from 'next/navigation'
import EmailAuth from './EmailAuth'
import { DesktopSignInWaiting } from '@/components/desktop-shell/DesktopSignInWaiting'
import { DesktopServerLink } from '@/components/desktop-shell/DesktopServerLink'
import { useDesktopSignInWaiting } from '@/components/desktop-shell/desktop-sign-in'
import { Button } from '@/components/ui/button'
import { MCP_AUTHORIZE_PATH } from '@/lib/mcp/connect'
import Link from 'next/link'

const PATH_BASE = 'http://next.invalid'

export function AuthPageMethods({ phoneLeadsAlone, showGoogle, skipCaptcha, invitedOnly, passwordAllowed = false }: { phoneLeadsAlone: boolean; showGoogle: boolean; skipCaptcha: boolean; invitedOnly: boolean; passwordAllowed?: boolean }) {
    const searchParams = useSearchParams()
    const tRetry = useTranslations('auth.oauthRetry')
    const tPassword = useTranslations('auth.password')
    // A Google or Apple sign-in that failed upstream comes back to `/`, which sends it here with the
    // error folded into `next`: it is said here, and left out of where they go once signed in.
    const asked = new URL(internalPath(searchParams.get('next'), routes.home), PATH_BASE)
    const failure = oauthErrorCode(asked)
    const cleaned = withoutOAuthError(asked)
    const next = `${cleaned.pathname}${cleaned.search}`
    // Read from the cookie the click left, which the server render cannot see.
    const [provider, setProvider] = useState<OAuthProvider | null>(null)
    const retry = failure ? oauthRetryCopy(failure, provider ? OAUTH_PROVIDER_CONFIG[provider].label : null, tRetry) : null
    useEffect(() => {
        if (!failure) return
        const left = oauthProviderLeftFor()
        track('oauth_sign_in_failed', { code: failure, provider: left })
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setProvider(left)
    }, [failure])
    const router = useRouter()
    const phoneOffered = PHONE_ENABLED && !invitedOnly
    // A link that carries an address was written for the email form.
    const initialMethod = searchParams.get('email') || !phoneOffered ? 'email' : 'phone'
    const passwordOnly = !invitedOnly && searchParams.get('method') === 'password'
    const funnel = useSignupFunnel({ surface: 'auth_page', active: !passwordOnly, initialStep: initialMethod })
    const waitingForBrowser = useDesktopSignInWaiting()
    const google = showGoogle && ENABLED_OAUTH_PROVIDERS.includes('google')
    const apple = ENABLED_OAUTH_PROVIDERS.includes('apple')
    const passkey = usePasskeySignInOffered()

    // Google and Apple come back through /auth/callback, which only knows where to go from this cookie.
    const leaveForProvider = () => {
        funnel.markConverted()
        writeAuthReturnCookie(next)
    }

    const enter = () => {
        funnel.markConverted()
        router.refresh()
        router.push(next)
    }

    // A full load, so the proxy reads the session the hub raised from its cookies.
    const enterAtOnce = () => {
        funnel.markConverted()
        window.location.assign(next)
    }

    if (passwordOnly) return <PasswordSignInForm onSignedIn={enter} />
    if (waitingForBrowser) return <DesktopSignInWaiting provider={waitingForBrowser} />

    return (
        <>
            {retry && (
                <div role="alert" className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
                    <p className="font-medium text-foreground">{retry.title}</p>
                    <p className="text-muted-foreground">{retry.subtitle}</p>
                </div>
            )}
            <AuthMethods
                initialMethod={initialMethod}
                phoneLeadsAlone={phoneLeadsAlone}
                onMethodChange={method => funnel.setStep(signupStep(method))}
                oauth={
                    !invitedOnly &&
                    (google || apple || passkey) && (
                        <>
                            {google && <OAuthSignInButton provider="google" verb="Sign in with" onLeave={leaveForProvider} />}
                            {apple && <OAuthSignInButton provider="apple" verb="Sign in with" onLeave={leaveForProvider} />}
                            {passkey && <PasskeySignInButton onSignedIn={enterAtOnce} />}
                        </>
                    )
                }
                phone={phoneOffered ? surroundings => <PhoneSignIn onSignedIn={enter} onStepChange={step => funnel.setStep(signupStep('phone', step === 'code'))} skipCaptcha={skipCaptcha} {...surroundings} /> : undefined}
                email={beforeEmail => <EmailAuth beforeEmail={beforeEmail} onStepChange={step => funnel.setStep(signupStep('email', step === 'code'))} onSignedIn={enter} skipCaptcha={skipCaptcha} invitedOnly={invitedOnly} passwordAllowed={passwordAllowed} />}
            />
            {!invitedOnly && <DesktopServerLink />}
            {/* An app directory's reviewer (ChatGPT's) signs in with the password an admin gave its
                account: the way there shows only on the way to an MCP consent. */}
            {!invitedOnly && next.startsWith(MCP_AUTHORIZE_PATH) && (
                <Button variant="ghost" size="sm" className="w-full text-muted-foreground" asChild>
                    <Link href={`/auth?method=password&next=${encodeURIComponent(next)}`}>{tPassword('password')}</Link>
                </Button>
            )}
        </>
    )
}
