'use client'

import { track } from '@rerun/analytics/client'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { acceptOrganizationInvitationAction } from '@/ee/actions/organization-team.actions'
import { CONSOLE_HOME } from '@/ee/lib/organizations/console-routes'
import type { TeamInvitationView } from '@/ee/services/organization-team.service'
import { useSwitchAccount } from '@/hooks/useSwitchAccount'
import { writePendingInviteCookie } from '@/lib/auth/pending-invite'

import { attempt } from '../attempt'
import { SquareLogo } from '../SquareLogo'
import { SCREEN_ROLE } from '../team/people'

type Invitation = Exclude<TeamInvitationView, { status: 'joined' }>
type Offer = Extract<Invitation, { email: string }>

// The invitation or the account changed since the page was read: it is read again.
const STALE_CODES = ['invitationNotFound', 'invitationInvalid', 'invitationExpired', 'invitationForEmail', 'signInToAcceptInvitation']

export function JoinCard({ token, invitation }: { token: string; invitation: Invitation }) {
    const t = useTranslations('organization.join')
    const tInvite = useTranslations('auth.invite')
    const router = useRouter()
    const { switching, switchTo } = useSwitchAccount()
    const [leaving, setLeaving] = useState(false)
    const [outcome, setOutcome] = useState<'failed' | 'suspended' | null>(null)
    const state = outcome ?? invitation.status
    useEffect(() => track('org_invite_viewed', { state }), [state])

    const join = async ({ organizationName, role }: Offer) => {
        setLeaving(true)
        const result = await attempt(() => acceptOrganizationInvitationAction(token))
        if (result.ok) {
            track('org_invite_joined', { role: SCREEN_ROLE[role] })
            toast.success(t('joined.title', { organization: organizationName }), { description: t(`joined.${role}`) })
            return router.replace(CONSOLE_HOME)
        }
        setLeaving(false)
        if (result.code && STALE_CODES.includes(result.code)) {
            setOutcome(null)
            return router.refresh()
        }
        setOutcome(result.code === 'organizationSuspended' ? 'suspended' : 'failed')
    }

    const signIn = (email: string) => {
        setLeaving(true)
        const here = window.location.pathname
        writePendingInviteCookie(here)
        window.location.href = `/auth?email=${encodeURIComponent(email)}&next=${encodeURIComponent(here)}`
    }

    if (invitation.status === 'notFound') return <Frame title={tInvite('notFound.title')}>{tInvite('notFound.message')}</Frame>

    const { organizationName: organization, inviter } = invitation
    const ask = { known: inviter ? 'yes' : 'no', inviter: inviter ?? '' }
    const header = (
        <div className="flex items-center gap-3">
            <SquareLogo name={organization} iconUrl={invitation.brand.iconUrl} className="size-10 rounded-xl" />
            <div className="min-w-0">
                <p className="truncate text-sm font-medium">{organization}</p>
                {inviter && <p className="truncate text-xs text-muted-foreground">{t('invitedBy', { inviter })}</p>}
            </div>
        </div>
    )

    if (state === 'expired') return <Frame header={header} title={tInvite('expired.title')}>{t('expired', ask)}</Frame>
    if (state === 'suspended') return <Frame header={header} title={t('suspended.title', { organization })}>{t('suspended.line', ask)}</Frame>
    if (!('email' in invitation)) return <Frame header={header} title={t('used.title')}>{t('used.line', ask)}</Frame>

    const { email, role } = invitation
    if (state === 'failed') {
        return (
            <Frame
                header={header}
                title={t('failed.title')}
                action={
                    <Button variant="outline" className="w-full" loading={leaving} onClick={() => void join(invitation)}>
                        {t('failed.again')}
                    </Button>
                }
            >
                {t('failed.line', ask)}
            </Frame>
        )
    }
    if (state === 'otherAccount') {
        return (
            <Frame
                header={header}
                title={tInvite('mismatch.title')}
                action={
                    <Button className="w-full" loading={switching} onClick={() => void switchTo(email)}>
                        <span className="min-w-0 truncate">{tInvite('mismatch.switch', { email })}</span>
                    </Button>
                }
            >
                {t('otherAccount', { email })}
            </Frame>
        )
    }
    const signedOut = state === 'signedOut'
    return (
        <Frame
            header={header}
            title={t('title', { organization })}
            action={
                <Button className="w-full" loading={leaving} onClick={() => (signedOut ? signIn(email) : void join(invitation))}>
                    <span className="min-w-0 truncate">{signedOut ? tInvite('redirect.continue') : t('title', { organization })}</span>
                </Button>
            }
        >
            <span className="block">{t(`as.${role}`)}</span>
            {signedOut && <span className="block">{t('signIn', { email })}</span>}
        </Frame>
    )
}

function Frame({ header, title, action, children }: { header?: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
    return (
        <motion.div {...MOTION.rise}>
            <Card className="space-y-5 p-8">
                {header}
                <div className="space-y-2">
                    <h1 className="text-xl font-semibold tracking-tight text-balance break-words">{title}</h1>
                    <p className="space-y-2 text-sm text-pretty break-words text-muted-foreground">{children}</p>
                </div>
                {action}
            </Card>
        </motion.div>
    )
}
