'use client'

import { ACCOUNT_LINK_ERROR_PARAM, ACCOUNT_LINK_PROVIDER_PARAM, ACCOUNT_PARAM, linkErrorMessage } from '@/lib/auth/link-intent'
import { oauthErrorCode, withoutOAuthError } from '@/lib/auth/oauth-error'
import { isOAuthProvider } from '@/lib/auth/oauth-providers'
import { clearSearchParams } from '@/lib/clear-search-params'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'
import { useAccountStore } from '@/stores/account.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { useEffect } from 'react'
import { toast } from 'sonner'

export function useSignInLinks() {
    const tLinkError = useTranslations('account.signIn.linkError')
    const searchParams = useSearchParams()
    const { loading } = useSession()

    // The workspace a landing named is pinned by the session once it loads: the URL has done its job.
    useEffect(() => {
        if (loading) return
        clearSearchParams(WORKSPACE_PARAM)
    }, [loading])

    // Connecting a provider from the account settings leaves the app and comes back here: the
    // settings reopen where they were left, with the reason when the connection was refused.
    useEffect(() => {
        if (searchParams.get(ACCOUNT_PARAM) !== 'sign-in' || loading) return
        const linkError = searchParams.get(ACCOUNT_LINK_ERROR_PARAM)
        const linkProvider = searchParams.get(ACCOUNT_LINK_PROVIDER_PARAM)
        useAccountStore.getState().openAccount('sign-in')
        if (linkError) toast.error(linkErrorMessage(linkError, isOAuthProvider(linkProvider) ? linkProvider : 'google', tLinkError))
        clearSearchParams(ACCOUNT_PARAM, ACCOUNT_LINK_ERROR_PARAM, ACCOUNT_LINK_PROVIDER_PARAM)
    }, [searchParams, loading, tLinkError])

    // A provider sign-in that failed upstream lands here with the error in the URL, where it would
    // otherwise stay for the whole session. Someone signed out is told on the sign-in page; an
    // account already signed in got here through another tab, and has nothing to hear.
    useEffect(() => {
        if (loading) return
        const url = new URL(window.location.href)
        if (!oauthErrorCode(url)) return
        const clean = withoutOAuthError(url)
        window.history.replaceState(null, '', `${clean.pathname}${clean.search}${clean.hash}`)
    }, [searchParams, loading])
}
