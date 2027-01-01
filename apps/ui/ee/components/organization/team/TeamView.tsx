'use client'

import { InfoHint } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'

import { ConsolePage, TaskCard } from '../page/ConsolePage'
import { Face, Section } from '../parts'
import type { WriteBlock } from '../types'
import { InviteLine, type InviteTeammate } from './InviteLine'
import { calledName, type TeamInvite, type Teammate } from './people'
import { TeamRows, type TeamActions } from './TeamRows'

type TeamViewProps = Omit<TeamActions, 'block'> & {
    organizationName: string
    people: Teammate[]
    invites: TeamInvite[]
    block: WriteBlock | null
    onInvite: InviteTeammate
}

// Alone, the invitation is the task of the page, the email it sends beside it. With a team, one line over the lists.
export function TeamView({ organizationName, people, invites, block, onInvite, ...changes }: TeamViewProps) {
    const t = useTranslations('organization.team')
    const alone = people.length <= 1 && invites.length === 0
    const lastAdmin = people.filter(person => person.role === 'owner').length <= 1
    const line = <InviteLine people={people} invites={invites} block={block} onInvite={onInvite} />
    return (
        <ConsolePage title={t('title')} lead={t('lead')} aside={<FaceStack people={people} invited={invites.length} />}>
            {alone ? (
                <TaskCard title={t('invite.title')} info={<InfoHint about={t('invite.title')}>{t('rolesInfo')}</InfoHint>} line={t('invite.line')} side={<InvitationEmail organization={organizationName} inviter={people[0]} />} sideClassName="h-auto justify-center sm:h-auto">
                    {line}
                </TaskCard>
            ) : (
                line
            )}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-2">
                {(['owner', 'admin'] as const).map(role => {
                    const ofRole = people.filter(person => person.role === role)
                    const invited = invites.filter(invite => invite.role === role)
                    return (
                        <Section key={role} title={t(`sections.${role}`)} description={t(`roles.${role}.line`)} meta={ofRole.length + invited.length}>
                            <TeamRows people={ofRole} invites={invited} lastAdmin={lastAdmin} actions={{ block, ...changes }} />
                        </Section>
                    )
                })}
            </div>
        </ConsolePage>
    )
}

function FaceStack({ people, invited }: { people: Teammate[]; invited: number }) {
    const t = useTranslations('organization')
    return (
        <span className="flex items-center gap-2.5">
            <span aria-hidden className="flex -space-x-2">
                {people.slice(0, 4).map(person => (
                    <Face key={person.userId} name={calledName(person, t('people.unknown'))} photo={person.photo} className="size-7 ring-2 ring-background" />
                ))}
            </span>
            <span className="text-sm text-muted-foreground tabular-nums">{t('team.count', { people: people.length, invited })}</span>
        </span>
    )
}

function InvitationEmail({ organization, inviter }: { organization: string; inviter?: Teammate }) {
    const t = useTranslations('organization')
    const words = { organization, inviter: inviter ? calledName(inviter, t('people.unknown')) : organization }
    return (
        <div aria-hidden className="mx-auto w-full max-w-md space-y-4 rounded-xl bg-background p-5 text-sm shadow-xs ring-1 ring-border">
            <p className="text-xs text-muted-foreground">{t('team.mail.subject', words)}</p>
            <p className="text-lg font-semibold tracking-tight text-balance">{t('team.mail.heading', words)}</p>
            <p className="text-pretty text-muted-foreground">{t('team.mail.body', words)}</p>
            <Button size="sm" tabIndex={-1} className="pointer-events-none max-w-full">
                <span className="truncate">{t('team.mail.button', words)}</span>
            </Button>
            <p className="text-xs text-muted-foreground">{t('team.mail.foot')}</p>
        </div>
    )
}
