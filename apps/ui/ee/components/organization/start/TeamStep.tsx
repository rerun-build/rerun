'use client'

import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { PanelList, PanelRow, Spinner } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { XIcon } from '@/lib/icons'

import { LISTED } from '../page/listed'
import { Face } from '../parts'
import { InviteLine } from '../team/InviteLine'
import type { TeamInvite, Teammate } from '../team/people'
import { StepHeading, StepNote } from './StepParts'
import type { TeamStepState } from './useTeamStep'

type TeamStepProps = { userId: string; email: string | null; team: TeamStepState }

export function TeamStep({ userId, email, team }: TeamStepProps) {
    const t = useTranslations('organization')
    const { line } = team
    const [self] = useState<Teammate>(() => ({ userId, email, name: null, photo: null, role: 'owner', isSelf: true, joinedAt: new Date().toISOString() }))
    useEffect(() => {
        line.current?.querySelector('input')?.focus()
    }, [line])
    return (
        <>
            <StepHeading title={t('team.invite.title')} lead={t('team.lead')} />
            <div
                ref={line}
                className="space-y-1.5"
                onSubmitCapture={team.onSubmit}
                onSubmit={team.onSubmitted}
                onChange={({ target }) => {
                    if (target instanceof HTMLInputElement && target.type === 'email') team.type(target.value)
                }}
            >
                <label htmlFor="invite-email" className="block text-xs font-medium text-muted-foreground">
                    {t('team.invite.email')}
                </label>
                <InviteLine people={[self]} invites={team.invites} block={null} onInvite={team.invite} />
                <StepNote note={team.missing ? t('start.team.missing') : null} />
            </div>
            <AnimatedSize>
                {team.invites.length > 0 && (
                    <PanelList>
                        <AnimatedList>
                            {team.invites.map(invite => (
                                <AnimatedListItem key={invite.email} className={LISTED}>
                                    <InvitedRow invite={invite} cancelling={team.cancelling === invite.id} onCancel={() => void team.cancel(invite)} />
                                </AnimatedListItem>
                            ))}
                        </AnimatedList>
                    </PanelList>
                )}
            </AnimatedSize>
        </>
    )
}

function InvitedRow({ invite: { id, email, role }, cancelling, onCancel }: { invite: TeamInvite; cancelling: boolean; onCancel: () => void }) {
    const t = useTranslations('organization')
    return (
        <PanelRow
            leading={<Face name={email} className="opacity-60" />}
            title={email}
            description={t('start.team.pending')}
            actions={
                <>
                    <span className="px-1 text-xs text-muted-foreground">{t(`team.roles.${role}.label`)}</span>
                    {cancelling ? (
                        <Spinner className="m-2 size-4 text-muted-foreground" />
                    ) : (
                        id && (
                            <Button type="button" variant="ghost" size="icon" aria-label={t('start.team.cancel', { email })} className="text-muted-foreground" onClick={onCancel}>
                                <XIcon />
                            </Button>
                        )
                    )}
                </>
            }
        />
    )
}
