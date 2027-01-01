'use client'

import { PanelList, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { OPTION_LIST_CLASS, OptionWithDescription } from '@/components/dialogs/AccessLevelOption'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { PlusIcon, XIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import { Face, Section } from '../parts'
import type { ConsoleInvitation, ConsolePerson } from '../types'
import type { GivableRole } from './useClientRoles'

type ClientPeopleProps = {
    members: ConsolePerson<string>[]
    invitations: ConsoleInvitation[]
    roles: GivableRole[]
    isAdmin: (roleId: string | undefined) => boolean
    held: WriteGuard
    // Why nobody's place changes, when the client is put away.
    unavailable?: string
    onInvite: () => void
    onRoleChange: (person: ConsolePerson<string>, roleId: string) => void
    onRemove: (person: ConsolePerson<string>) => void
    onRevoke: (invitation: ConsoleInvitation) => void
}

export function ClientPeople({ members, invitations, roles, isAdmin, held, unavailable, onInvite, onRoleChange, onRemove, onRevoke }: ClientPeopleProps) {
    const t = useTranslations('organization')
    const admins = members.filter(member => isAdmin(member.role)).length
    const lockedReason = (person: ConsolePerson<string>) => unavailable ?? (isAdmin(person.role) && admins <= 1 ? t('people.lastAdmin') : undefined)
    const count = members.length + invitations.length
    return (
        <Section
            title={t('client.people.title')}
            meta={count}
            actions={
                !unavailable && (
                    <Button variant="outline" size="sm" onClick={held.guard(onInvite)}>
                        <PlusIcon />
                        {t('people.invite')}
                    </Button>
                )
            }
        >
            {count === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{t('people.empty')}</p>
            ) : (
                <PanelList>
                    {members.map(person => {
                        const name = person.name ?? person.email ?? t('people.unknown')
                        const locked = lockedReason(person)
                        return (
                            <PanelRow
                                key={person.userId}
                                leading={<Face name={name} photo={person.photo} />}
                                title={
                                    <>
                                        {name}
                                        {person.isSelf && <span className="ms-1.5 text-xs font-normal text-muted-foreground">{t('people.you')}</span>}
                                    </>
                                }
                                description={person.name ? person.email : undefined}
                                actions={
                                    <>
                                        <RolePicker name={name} value={person.role} roles={roles} lockedReason={locked} onChange={held.allow((role: string) => onRoleChange(person, role))} />
                                        <RemoveButton label={t('people.remove', { name })} title={t('people.removeConfirm.title', { name })} description={t('people.removeConfirm.workspace')} confirmLabel={t('people.removeConfirm.confirm')} lockedReason={locked} held={held} onConfirm={() => onRemove(person)} />
                                    </>
                                }
                            />
                        )
                    })}
                    {invitations.map(invitation => (
                        <PanelRow
                            key={invitation.id}
                            leading={<Face name={invitation.email} className="opacity-50" />}
                            title={<span className="text-muted-foreground">{invitation.email}</span>}
                            description={t('people.pending')}
                            actions={
                                <>
                                    {invitation.role && <RolePicker name={invitation.email} value={invitation.role} roles={roles} lockedReason={t('client.people.inviteRole')} />}
                                    <RemoveButton
                                        label={t('people.revoke', { email: invitation.email })}
                                        title={t('people.revokeConfirm.title')}
                                        description={t('people.revokeConfirm.description', { email: invitation.email })}
                                        confirmLabel={t('people.revokeConfirm.confirm')}
                                        cancelLabel={t('people.revokeConfirm.keep')}
                                        lockedReason={unavailable}
                                        held={held}
                                        onConfirm={() => onRevoke(invitation)}
                                    />
                                </>
                            }
                        />
                    ))}
                </PanelList>
            )}
        </Section>
    )
}

function RolePicker({ name, value, roles, lockedReason, onChange }: { name: string; value: string; roles: GivableRole[]; lockedReason?: string; onChange?: (role: string) => void }) {
    const t = useTranslations('organization')
    const groups = [
        { label: t('client.people.rerunRoles'), roles: roles.filter(role => !role.mine) },
        { label: t('client.people.yourRoles'), roles: roles.filter(role => role.mine) },
    ].filter(group => group.roles.length > 0)
    return (
        <TooltipDisabledReason reason={lockedReason}>
            <Select value={value} onValueChange={onChange} disabled={!!lockedReason}>
                <SelectTrigger size="sm" aria-label={t('people.role', { name })} className="w-36">
                    <SelectValue>{roles.find(role => role.value === value)?.label ?? value}</SelectValue>
                </SelectTrigger>
                <SelectContent position="popper" align="end" className={OPTION_LIST_CLASS}>
                    {groups.map((group, index) => (
                        <SelectGroup key={group.label}>
                            {index > 0 && <SelectSeparator />}
                            <SelectLabel>{group.label}</SelectLabel>
                            {group.roles.map(role => (
                                <SelectItem key={role.value} value={role.value}>
                                    <OptionWithDescription label={role.label} description={role.description} />
                                </SelectItem>
                            ))}
                        </SelectGroup>
                    ))}
                </SelectContent>
            </Select>
        </TooltipDisabledReason>
    )
}

type RemoveButtonProps = { label: string; title: string; description: string; confirmLabel: string; cancelLabel?: string; lockedReason?: string; held: WriteGuard; onConfirm: () => void }

function RemoveButton({ label, title, description, confirmLabel, cancelLabel, lockedReason, held, onConfirm }: RemoveButtonProps) {
    const [confirming, setConfirming] = useState(false)
    return (
        <>
            <TooltipDisabledReason reason={lockedReason}>
                <Button variant="ghost" size="icon-sm" aria-label={label} disabled={!!lockedReason} className="text-muted-foreground" onClick={held.guard(() => setConfirming(true))}>
                    <XIcon />
                </Button>
            </TooltipDisabledReason>
            <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={title} description={description} confirmLabel={confirmLabel} cancelLabel={cancelLabel} onConfirm={onConfirm} />
        </>
    )
}
