import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { notFound, redirect } from 'next/navigation'

import { BrandStyle } from '@/components/brand/BrandStyle'
import { loadOrganizationInvitationAction } from '@/ee/actions/organization-team.actions'
import { JoinCard } from '@/ee/components/organization/join/JoinCard'
import { CONSOLE_HOME } from '@/ee/lib/organizations/console-routes'

// Opening the link changes nothing: whoever it was sent to joins with the button, not the scanner of their mailbox.
export default async function TeamInvitePage({ params }: { params: Promise<{ token: string }> }) {
    if (!ORGANIZATIONS_ENABLED) notFound()
    const { token } = await params
    const invitation = await loadOrganizationInvitationAction(token)
    if (invitation.status === 'joined') redirect(CONSOLE_HOME)
    return (
        <>
            {'brand' in invitation && <BrandStyle brand={invitation.brand} />}
            <JoinCard token={token} invitation={invitation} />
        </>
    )
}
