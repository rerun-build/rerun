import { firstBuild } from '@/app/api/v1/_lib/legacy-client'
import { ownsEmail } from '@/lib/auth/account-emails'
import { IN_BROWSER_PARAM } from '@/lib/auth/pending-invite'
import { accountLabel } from '@/lib/auth/placeholder-email'
import { describeUserAgent, type DeviceOs } from '@/lib/auth/two-step/devices'
import { requestOrigin } from '@/lib/request-host'
import { acceptInvitationAction, joinedWorkspaceForInvitationAction, loadInvitationAction } from '@/app/api/_actions/members.actions'
import { routes } from '@/lib/routes'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'
import { getAuthUser } from '@/supabase/session/getServerSession'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { askSignInForInvitation } from './actions'
import { InviteAppCard } from './InviteAppCard'
import { InviteCard } from './InviteCard'
import { InviteMismatch } from './InviteMismatch'
import { InviteRedirect } from './InviteRedirect'
import { getTranslations } from 'next-intl/server'

// The first build of each app that accepts an invitation's link: unset, the phone signs in in the
// browser, as an older build would show the link as a screen it does not have.
const FIRST_INVITE_BUILD_ENV: Partial<Record<DeviceOs, string>> = { iOS: 'MOBILE_IOS_INVITE_BUILD', Android: 'MOBILE_ANDROID_INVITE_BUILD' }

// The app keeps the link while the person signs in, then accepts it on the server it is signed in to,
// if it is the one the invitation comes from.
async function appInviteUrl(token: string): Promise<string | undefined> {
    const requestHeaders = await headers()
    const device = describeUserAgent(requestHeaders.get('user-agent'))
    if (device.app !== 'browser' || !device.phone || !device.os) return undefined
    const buildEnv = FIRST_INVITE_BUILD_ENV[device.os]
    if (!buildEnv || firstBuild(buildEnv) === null) return undefined
    return `rerun://invite/${encodeURIComponent(token)}?server=${encodeURIComponent(requestOrigin(requestHeaders))}`
}

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ [IN_BROWSER_PARAM]?: string }> }) {
    const { token } = await params
    const appUrl = (await searchParams)[IN_BROWSER_PARAM] === '1' ? undefined : await appInviteUrl(token)
    const inBrowser = `/invite/${encodeURIComponent(token)}?${IN_BROWSER_PARAM}=1`
    const t = await getTranslations('auth.invite')
    const tErrors = await getTranslations('errors')

    const invite = await loadInvitationAction(token)
    if (invite.status === 'not_found') return <InviteCard title={t('notFound.title')} message={t('notFound.message')} />
    if (invite.status === 'elsewhere') redirect(invite.url)
    if (invite.status === 'unavailable') {
        const joinedWorkspaceId = await joinedWorkspaceForInvitationAction(token)
        if (joinedWorkspaceId !== null) redirect(`${routes.home}?${WORKSPACE_PARAM}=${joinedWorkspaceId}`)
        return <InviteCard title={t('unavailable.title')} message={t('unavailable.message')} />
    }
    if (invite.status === 'expired') return <InviteCard title={t('expired.title')} message={t('expired.message')} />

    const account = await getAuthUser()
    const beforeSignIn = askSignInForInvitation.bind(null, token)

    if (!account?.email) return <InviteRedirect next={appUrl ? inBrowser : `/invite/${token}`} email={invite.email} title={t('redirect.title', { workspace: invite.workspaceName })} message={t('redirect.message', { email: invite.email })} appUrl={appUrl} beforeSignIn={beforeSignIn} />
    if (!ownsEmail(account, invite.email)) return <InviteMismatch inviteEmail={invite.email} currentEmail={accountLabel(account.email) ?? account.email} workspaceName={invite.workspaceName} next={appUrl ? inBrowser : undefined} beforeSignIn={beforeSignIn} />

    if (appUrl) return <InviteAppCard title={t('redirect.title', { workspace: invite.workspaceName })} appUrl={appUrl} continueHref={inBrowser} />

    const result = await acceptInvitationAction(token)
    if (!result.ok) return <InviteCard title={t('joinFailed')} message={result.code ? tErrors(result.code, result.params as never) : result.error} />

    // Named in the URL so a tab already pinned on another workspace lands on the joined one.
    redirect(`${routes.home}?${WORKSPACE_PARAM}=${result.workspaceId}`)
}
