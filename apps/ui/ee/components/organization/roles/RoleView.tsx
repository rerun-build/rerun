'use client'

import { ROLE_NAME_MAX, type OrganizationRoleTemplate, type PermissionKey } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { GROUP_ICONS, groupLevel, PERMISSION_GROUPS, TIER_NAMES } from '@/components/settings/roles/permission-catalog'
import { RoleNameDialog } from '@/components/settings/roles/RoleNameDialog'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import type { ClientPerson, ConsoleRoles } from '@/ee/services/organization-people.service'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import { freeCopyName } from '../page/copy-name'
import { UsesBand } from '../page/UsesBand'
import { Section } from '../parts'
import type { WriteBlock } from '../types'
import { RoleFaces } from './RoleFaces'
import { RoleLevels, type LevelChange } from './RoleLevels'
import { RoleMenu } from './RoleMenu'
import { RolePeople } from './RolePeople'
import { builtInPermissions, holdersOf, roleColor, type BuiltInRole, type NewRole } from './roles'
import { useRoleSummary } from './useRoleSummary'

const FACES_SHOWN = 5

type RoleActions = {
    onLevel: (role: OrganizationRoleTemplate, change: LevelChange) => void
    onRename: (role: OrganizationRoleTemplate, name: string) => void
    onCreate: (role: NewRole) => void
    onDelete: (role: OrganizationRoleTemplate) => void
    onGive: (role: OrganizationRoleTemplate, person: ClientPerson) => void
    onReset: (person: ClientPerson) => void
}

// A role of the agency: what it can do, saved at each click, and the people who have it.
export function RoleView({ role, data, block, onLevel, onRename, onCreate, onDelete, onGive, onReset }: RoleActions & { role: OrganizationRoleTemplate; data: ConsoleRoles; block: WriteBlock | null }) {
    const t = useTranslations('organization.consoleRoles')
    const held = useHeldBy(block)
    const [naming, setNaming] = useState<'rename' | 'copy' | null>(null)
    const [deleting, setDeleting] = useState(false)
    const copyName = () =>
        freeCopyName(
            role.name,
            data.roles.map(other => other.name),
            ROLE_NAME_MAX,
            (name, count) => t('copyName', { name, count }),
        )
    return (
        <RolePage
            name={role.name}
            lead={t('page.lead')}
            aside={<RoleMenu name={role.name} held={held} onRename={() => setNaming('rename')} onDuplicate={() => setNaming('copy')} onDelete={() => setDeleting(true)} />}
            hero={<RoleBand color={roleColor(Math.max(0, data.roles.findIndex(other => other.id === role.id)))} permissions={role.permissions} holders={holdersOf(data.people, role.id)} />}
            line={t('page.levelsLine')}
            note={role.reach.kind === 'chosen' ? t('page.limited', { count: role.reach.workspaceIds.length }) : null}
            levels={<RoleLevels permissions={role.permissions} features={data.features} onChange={held.allow(change => onLevel(role, change))} />}
            people={<RolePeople roleRef={role.id} data={data} held={held} give={{ role, onGive: person => onGive(role, person), onReset }} />}
        >
            <RoleNameDialog
                mode={naming === 'copy' ? 'create' : 'rename'}
                initialName={naming === 'copy' ? copyName() : role.name}
                open={naming !== null}
                onOpenChange={open => !open && setNaming(null)}
                onSubmit={name => (naming === 'copy' ? onCreate({ name, permissions: role.permissions, from: 'copy' }) : onRename(role, name))}
            />
            <ConfirmDialog open={deleting} onOpenChange={setDeleting} title={t('deleteConfirm.title', { name: role.name })} description={t('deleteConfirm.description')} confirmLabel={t('deleteConfirm.confirm')} onConfirm={() => onDelete(role)} />
        </RolePage>
    )
}

// A role every workspace comes with, as it is set at first: its client changes it, not the agency.
export function BuiltInRoleView({ role, data, color }: { role: BuiltInRole; data: ConsoleRoles; color: string | null }) {
    const t = useTranslations('organization.consoleRoles')
    const tDefaults = useTranslations('dialogs.roles.defaults')
    const held = useHeldBy(null)
    const name = tDefaults(`${role}.name`)
    const permissions = builtInPermissions(role)
    return (
        <RolePage
            name={name}
            lead={tDefaults(`${role}.summary`)}
            hero={<RoleBand color={color} permissions={permissions} holders={holdersOf(data.people, role)} />}
            line={t('builtIn.line')}
            levels={<RoleLevels permissions={permissions} features={data.features} />}
            people={<RolePeople roleRef={role} data={data} held={held} />}
        />
    )
}

type RolePageProps = { name: string; lead: string; aside?: ReactNode; hero: ReactNode; line: string; note?: string | null; levels: ReactNode; people: ReactNode; children?: ReactNode }

function RolePage({ name, lead, aside, hero, line, note, levels, people, children }: RolePageProps) {
    const t = useTranslations('organization.consoleRoles')
    return (
        <ConsolePage title={name} lead={lead} back={{ label: t('title'), href: CONSOLE_SECTIONS.roles!, always: true }} aside={aside}>
            {hero}
            {note && <p className="-mt-4 text-sm text-pretty text-muted-foreground">{note}</p>}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:items-start">
                <Section title={t('page.levels')} description={line}>
                    {levels}
                </Section>
                <div className="min-w-0 lg:sticky lg:top-4">{people}</div>
            </div>
            {children}
        </ConsolePage>
    )
}

type RoleBandProps = { color: string | null; permissions: readonly PermissionKey[]; holders: ClientPerson[] }

// Who has the role, and a chip for each part it reaches.
function RoleBand({ color, permissions, holders }: RoleBandProps) {
    const t = useTranslations('organization.consoleRoles')
    const tRoles = useTranslations('dialogs.roles')
    const summary = useRoleSummary()
    const granted = new Set(permissions)
    const uses = PERMISSION_GROUPS.flatMap(group => {
        const level = groupLevel(group, granted)
        if (level === 'none') return []
        const part = tRoles(`groups.${group.id}`)
        const covers = group.permissions.filter(permission => granted.has(permission.key)).map(permission => tRoles(`permissions.${permission.key}`))
        return [{ id: group.id, title: t('page.part', { part, level: level === 'custom' ? tRoles('custom') : tRoles(`levels.${TIER_NAMES[level]}`) }), line: t(`parts.${group.id}`), covers, marks: [{ name: part, icon: GROUP_ICONS[group.id] }] }]
    })
    return (
        <UsesBand
            title={t('page.holders', { count: holders.length })}
            lead={permissions.length === 0 ? t('page.empty') : summary(permissions)}
            top={<RoleFaces people={holders} max={FACES_SHOWN} className="mb-2" faceClassName="size-7 text-[10px] ring-white" />}
            color={color}
            uses={uses}
        />
    )
}
