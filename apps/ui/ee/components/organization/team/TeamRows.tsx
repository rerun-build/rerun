'use client'

import { timeAgo } from '@rerun/i18n/format'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { PanelList, PanelRow } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EllipsisIcon, SendIcon, Trash2Icon, XIcon } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { LimitNote } from '../page/LimitNote'
import { LISTED } from '../page/listed'
import { Face } from '../parts'
import type { OrganizationRole, WriteBlock } from '../types'
import { calledName, daysLeft, isExpired, type TeamInvite, type Teammate } from './people'
import { RoleSelect } from './RoleSelect'

export type TeamActions = {
    block: WriteBlock | null
    onRole: (person: Teammate, role: OrganizationRole) => void
    onRemove: (person: Teammate) => void
    onResend: (invite: TeamInvite) => void
    onCancel: (invite: TeamInvite) => void
}

type TeamRowsProps = { people: Teammate[]; invites: TeamInvite[]; lastAdmin: boolean; actions: TeamActions }

export function TeamRows({ people, invites, lastAdmin, actions }: TeamRowsProps) {
    const t = useTranslations('organization.team')
    return (
        <PanelList>
            {people.length + invites.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t('empty')}</p>}
            <AnimatedList appearOnMount={false}>
                {people.map(person => (
                    <AnimatedListItem key={person.userId} className={LISTED}>
                        <PersonRow person={person} lastAdmin={lastAdmin && person.role === 'owner'} actions={actions} />
                    </AnimatedListItem>
                ))}
                {invites.map(invite => (
                    <AnimatedListItem key={invite.id} className={LISTED}>
                        <InviteRow invite={invite} actions={actions} />
                    </AnimatedListItem>
                ))}
            </AnimatedList>
        </PanelList>
    )
}

function RowMenu({ label, children }: { label: string; children: ReactNode }) {
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={label} className="text-muted-foreground">
                    <EllipsisIcon className="size-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-48">
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

// The role column lines up whether a row has a menu or not.
const MENU_SPACE = <span aria-hidden className="size-7 shrink-0" />

function PersonRow({ person, lastAdmin, actions }: { person: Teammate; lastAdmin: boolean; actions: TeamActions }) {
    const t = useTranslations('organization')
    const locale = useLocale()
    const { allow } = useHeldBy(actions.block)
    const [removing, setRemoving] = useState(false)
    const [locked, setLocked] = useState(false)
    const name = calledName(person, t('people.unknown'))
    const lock = lastAdmin ? t('team.locks.lastAdmin') : person.isSelf ? t('team.locks.self') : null
    const change = allow((role: OrganizationRole) => {
        if (lock) return setLocked(true)
        actions.onRole(person, role)
    })
    return (
        <>
            <PanelRow
                leading={<Face name={name} photo={person.photo} />}
                title={
                    <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{name}</span>
                        {person.isSelf && <span className="shrink-0 text-xs font-normal text-muted-foreground">{t('people.you')}</span>}
                    </span>
                }
                description={
                    <span>
                        {person.name && person.email}
                        <span suppressHydrationWarning className="max-sm:hidden">
                            {person.name && person.email && ' · '}
                            {t('team.joined', { when: timeAgo(person.joinedAt, locale) })}
                        </span>
                    </span>
                }
                actions={
                    <>
                        <RoleSelect role={person.role} onRole={change} label={t('people.role', { name })} variant="ghost" />
                        {person.isSelf ? (
                            MENU_SPACE
                        ) : (
                            <RowMenu label={t('team.menu.label', { name })}>
                                <DropdownMenuItem variant="destructive" onSelect={allow(() => (lock ? setLocked(true) : setRemoving(true)))}>
                                    <Trash2Icon />
                                    {t('team.menu.remove')}
                                </DropdownMenuItem>
                            </RowMenu>
                        )}
                    </>
                }
            />
            <div className="px-3">
                <LimitNote shown={locked && lock !== null} title={lock ?? ''} className="mb-3" />
            </div>
            <ConfirmDialog open={removing} onOpenChange={setRemoving} title={t('team.remove.title', { name })} description={t('team.remove.line')} confirmLabel={t('team.remove.confirm')} onConfirm={() => actions.onRemove(person)} />
        </>
    )
}

function InviteRow({ invite, actions }: { invite: TeamInvite; actions: TeamActions }) {
    const t = useTranslations('organization.team')
    const { allow } = useHeldBy(actions.block)
    const [cancelling, setCancelling] = useState(false)
    const { email, role, expiresAt, invitedBy } = invite
    const expired = isExpired(expiresAt)
    const resend = allow(() => actions.onResend(invite))
    return (
        <>
            <PanelRow
                leading={<Face name={email} className="opacity-50" />}
                title={<span className="text-muted-foreground">{email}</span>}
                description={
                    <span>
                        <span suppressHydrationWarning className={expired ? 'text-warning' : undefined}>{expired ? t('expired') : t('pending', { days: daysLeft(expiresAt) })}</span>
                        {invitedBy && <span className="max-sm:hidden"> · {t('invitedBy', { name: invitedBy })}</span>}
                    </span>
                }
                actions={
                    <>
                        {expired && (
                            <Button variant="outline" size="xs" onClick={resend}>
                                {t('resend')}
                            </Button>
                        )}
                        <span className="px-2.5 text-sm text-muted-foreground">{t(`roles.${role}.label`)}</span>
                        <RowMenu label={t('menu.label', { name: email })}>
                            <DropdownMenuItem onSelect={resend}>
                                <SendIcon />
                                {t('menu.resend')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={allow(() => setCancelling(true))}>
                                <XIcon />
                                {t('menu.cancel')}
                            </DropdownMenuItem>
                        </RowMenu>
                    </>
                }
            />
            <ConfirmDialog open={cancelling} onOpenChange={setCancelling} title={t('cancel.title')} description={t('cancel.line', { email })} confirmLabel={t('cancel.confirm')} cancelLabel={t('cancel.keep')} onConfirm={() => actions.onCancel(invite)} />
        </>
    )
}
