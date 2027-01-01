'use client'

import type { OrganizationRoleTemplate } from '@rerun/contracts'
import { Combobox, type ComboboxGroup } from '@rerun/ui/forms'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { Badge, PanelList, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import type { ClientPerson, ConsoleRoles } from '@/ee/services/organization-people.service'
import { XIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import { LISTED } from '../page/listed'
import { Face, Section } from '../parts'
import { holdersOf } from './roles'
import { useRoleName } from './useRoleName'

const keyOf = (person: ClientPerson) => `${person.workspaceId}:${person.id}`

// `give`: left out for a built-in role, which its client gives.
type RolePeopleProps = { roleRef: string; data: ConsoleRoles; held: WriteGuard; give?: { role: OrganizationRoleTemplate; onGive: (person: ClientPerson) => void; onReset: (person: ClientPerson) => void } }

export function RolePeople({ roleRef, data, held, give }: RolePeopleProps) {
    const t = useTranslations('organization.consoleRoles.people')
    const tPeople = useTranslations('organization.people')
    const holders = holdersOf(data.people, roleRef)
    const clientNames = useClientNames(data)
    return (
        <Section title={t('title')} meta={holders.length} description={give ? t('line') : undefined}>
            <div className="flex flex-col gap-3">
                {give && <AddPerson data={data} role={give.role} onGive={held.allow(give.onGive)} />}
                {holders.length === 0 ? (
                    <p className="px-1 text-xs text-muted-foreground">{give ? t('none') : t('nobody')}</p>
                ) : (
                    <PanelList>
                        <AnimatedList appearOnMount={false}>
                            {holders.map(person => {
                                const name = person.name || tPeople('unknown')
                                return (
                                    <AnimatedListItem key={keyOf(person)} className={LISTED}>
                                        <PanelRow
                                            leading={<Face name={name} photo={person.photo} />}
                                            title={name}
                                            description={clientNames.get(person.workspaceId)}
                                            actions={
                                                person.invited || person.lastAdmin ? (
                                                    <Badge size="sm" tone="neutral" glow={false}>
                                                        {person.invited ? tPeople('pending') : t('lastAdmin')}
                                                    </Badge>
                                                ) : (
                                                    give && (
                                                        <TooltipLabeled label={t('makeMember')}>
                                                            <Button variant="ghost" size="icon-sm" aria-label={t('makeNamedMember', { name })} className="text-muted-foreground" onClick={held.guard(() => give.onReset(person))}>
                                                                <XIcon />
                                                            </Button>
                                                        </TooltipLabeled>
                                                    )
                                                )
                                            }
                                        />
                                    </AnimatedListItem>
                                )
                            })}
                        </AnimatedList>
                    </PanelList>
                )}
            </div>
        </Section>
    )
}

function useClientNames({ clients }: ConsoleRoles) {
    const t = useTranslations('organization.workspaces')
    return new Map(clients.map(client => [client.id, client.name || t('unnamed')]))
}

function AddPerson({ data, role, onGive }: { data: ConsoleRoles; role: OrganizationRoleTemplate; onGive: (person: ClientPerson) => void }) {
    const t = useTranslations('organization.consoleRoles.people')
    const tPeople = useTranslations('organization.people')
    const roleName = useRoleName(data.roles)
    const clientNames = useClientNames(data)
    const joined = data.people.filter(person => !person.invited)
    if (joined.length === 0) return <p className="px-1 text-xs text-muted-foreground">{t('noneJoined')}</p>

    const hintOf = (person: ClientPerson) => {
        if (person.role.ref === role.id) return t('hasIt')
        return person.lastAdmin ? t('lastAdmin') : roleName(person.role)
    }
    const groups: ComboboxGroup[] = data.clients.flatMap(({ id }) => {
        const heading = clientNames.get(id) ?? ''
        const options = joined
            .filter(person => person.workspaceId === id)
            .map(person => {
                const label = person.name || tPeople('unknown')
                return { value: keyOf(person), label, keywords: [label, person.email ?? '', heading], leading: <Face name={label} photo={person.photo} className="size-5 text-[8px]" />, disabled: person.role.ref === role.id || person.lastAdmin, hint: hintOf(person) }
            })
        return options.length > 0 ? [{ id: String(id), heading, options }] : []
    })
    const give = (key: string) => {
        const person = joined.find(candidate => keyOf(candidate) === key)
        if (person) onGive(person)
    }
    return <Combobox groups={groups} value={undefined} onChange={give} placeholder={t('add')} searchPlaceholder={t('search')} emptyText={t('noMatch')} />
}
