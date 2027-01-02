'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { UserPlus } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { InviteDialog } from '../InviteDialog'
import { ConsolePage } from '../page/ConsolePage'
import { Section } from '../parts'
import type { OrganizationRole } from '../types'
import type { InviteTeammate } from './InviteLine'
import type { TeamInvite, Teammate } from './people'
import { TeamRows, type TeamActions } from './TeamRows'

type TeamPageProps = TeamActions & { people: Teammate[]; invites: TeamInvite[]; onInvite: InviteTeammate; startsOpen?: boolean }

// The team by role, and one button that opens the invitation.
export function TeamPage({ people, invites, onInvite, startsOpen = false, ...actions }: TeamPageProps) {
    const t = useTranslations('organization.team')
    const held = useHeldBy(actions.block)
    const [inviting, setInviting] = useState(startsOpen)
    const lastAdmin = people.filter(person => person.role === 'owner').length <= 1
    return (
        <ConsolePage
            title={t('title')}
            lead={t('lead')}
            aside={
                <Button className="max-sm:w-full" onClick={held.guard(() => setInviting(true))}>
                    <UserPlus />
                    {t('invite.submit')}
                </Button>
            }
        >
            {(['owner', 'admin'] as const).map(role => {
                const ofRole = people.filter(person => person.role === role)
                const invited = invites.filter(invite => invite.role === role)
                return (
                    <Section key={role} title={t(`sections.${role}`)} description={t(`roles.${role}.line`)} meta={ofRole.length + invited.length}>
                        <TeamRows people={ofRole} invites={invited} lastAdmin={lastAdmin} actions={actions} />
                    </Section>
                )
            })}
            <InviteDialog
                open={inviting}
                onOpenChange={setInviting}
                title={t('invite.title')}
                roles={(['admin', 'owner'] as const).map(role => ({ value: role, label: t(`roles.${role}.label`), description: t(`roles.${role}.line`) }))}
                onInvite={(email, role) => onInvite(email, role as OrganizationRole)}
            />
        </ConsolePage>
    )
}
