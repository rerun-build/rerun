'use client'

import { identifyPerson, track } from '@rerun/analytics/client'
import { useEffect } from 'react'

import { rememberWantedWorkspaces } from '@/ee/lib/organizations/wanted-workspaces'
import { personProperties } from '@/lib/analytics'
import { isFreshSignup, useReportAccountCreated } from '@/supabase/session/useReportAccountCreated'

import type { TrustpilotScore } from './AgencyQuote'
import { StartView } from './StartView'

type StartScreenProps = {
    initialName: string
    // How many client workspaces the site's price card was left on, kept for the payment.
    workspaces: number | null
    userId: string
    signedUpAt: string | null
    email: string | null
    closeHref: string
    otherTeam: string | null
    rating: TrustpilotScore | null
}

export function StartScreen({ workspaces, signedUpAt, ...view }: StartScreenProps) {
    const { userId, email } = view
    // The page has no session provider: it names the person itself, which merges the visitor of the
    // landing into the account, under the email the payment is told by too. It comes before the
    // report of the account born, which lands on the person named here.
    useEffect(() => {
        if (email) identifyPerson(email, personProperties(email))
        track('white_label_start_viewed', { account: isFreshSignup(signedUpAt) ? 'created' : 'signed_in' })
    }, [email, signedUpAt])
    useReportAccountCreated({ userId, email, signedUpAt, contentName: 'white_label' })
    useEffect(() => {
        if (workspaces !== null) rememberWantedWorkspaces(workspaces)
    }, [workspaces])
    return <StartView {...view} signedUpAt={signedUpAt} />
}
