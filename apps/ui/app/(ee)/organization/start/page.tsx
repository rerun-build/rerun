import { isWhiteLabel } from '@rerun/contracts'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { notFound, redirect } from 'next/navigation'

import { UnauthenticatedError } from '@/app/api/_auth/errors'
import { organizationEntryAction } from '@/ee/actions/organization-entry.actions'
import { StartScreen } from '@/ee/components/organization/start/StartScreen'
import { CONSOLE_SECTIONS, START_PATH } from '@/ee/lib/organizations/console-routes'
import { startExitHref } from '@/ee/lib/organizations/start-exit.server'
import { ownedOrganization, requireStartingAccount } from '@/ee/services/organization-opening.service'
import { getBrand } from '@/lib/brand/server'
import { routes } from '@/lib/routes'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { readTrustpilotRating } from '@rerun/cloud/testimonials.server'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.start')
    return { title: t('title'), robots: { index: false, follow: false } }
}

type Search = Record<string, string | string[] | undefined>

const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '')

// Where the landing's price card sends an agency, `?workspaces=N`. Signed out, the sign-in comes first
// and brings it back here. An account that already runs an organization goes to its console. Never on an
// organization's own address: a client is never sold the white label of the agency it buys from.
export default async function StartPage({ searchParams }: { searchParams: Promise<Search> }) {
    if (!ORGANIZATIONS_ENABLED || isWhiteLabel(await getBrand())) notFound()
    const search = await searchParams
    let account
    try {
        account = await requireStartingAccount()
    } catch (err) {
        if (!(err instanceof UnauthenticatedError)) throw err
        const back = `${START_PATH}?${new URLSearchParams(Object.entries(search).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : [])))}`
        redirect(`${routes.auth}?next=${encodeURIComponent(back)}`)
    }

    const supabase = createServiceRoleClient()
    if (await ownedOrganization(supabase, account.userId)) redirect(`${CONSOLE_SECTIONS.workspaces}?already=1`)
    const [closeHref, signup, otherTeam, rating] = await Promise.all([startExitHref(), selectMaybeSingle(supabase, 'users', ['signed_up_at'] as const, { id: account.userId }), organizationEntryAction(), readTrustpilotRating()])
    if (signup.error) console.error('[organizations] the sign-up date of an account could not be read', account.userId, signup.error)
    return (
        <StartScreen
            initialName={one(search.name).slice(0, 60)}
            workspaces={Number(one(search.workspaces)) || null}
            userId={account.userId}
            signedUpAt={signup.data?.signed_up_at ?? null}
            email={account.email}
            closeHref={closeHref}
            otherTeam={otherTeam?.name ?? null}
            rating={rating}
        />
    )
}
