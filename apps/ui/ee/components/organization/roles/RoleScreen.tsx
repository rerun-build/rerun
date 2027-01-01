'use client'

import { track } from '@rerun/analytics/client'
import type { OrganizationRoleTemplate } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

import { deleteOrganizationRoleAction, giveOrganizationRoleAction, listOrganizationRolesAction, resetOrganizationPersonRoleAction, updateOrganizationRoleAction } from '@/ee/actions/organization-roles.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import type { ClientPerson, ConsoleRoles, HeldRole } from '@/ee/services/organization-people.service'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import type { LevelChange } from './RoleLevels'
import { holdersOf, isBuiltInRole, roleInput } from './roles'
import { BuiltInRoleView, RoleView } from './RoleView'
import { useRoleCreate } from './useRoleCreate'

const MEMBER: HeldRole = { ref: 'member', kind: 'default', name: null }

const withRole = (data: ConsoleRoles, roleId: string, change: Partial<OrganizationRoleTemplate>): ConsoleRoles => ({ ...data, roles: data.roles.map(role => (role.id === roleId ? { ...role, ...change } : role)) })

const withHeld = (data: ConsoleRoles, person: ClientPerson, role: HeldRole): ConsoleRoles => ({ ...data, people: data.people.map(other => (other.id === person.id && other.workspaceId === person.workspaceId ? { ...other, role } : other)) })

export function RoleScreen({ roleId, initial }: { roleId: string; initial: ConsoleRoles }) {
    const t = useTranslations('organization')
    const router = useRouter()
    const { brand } = useConsole()
    const block = useWriteBlock()
    const { data, expect, reload } = useConsoleData<ConsoleRoles>(initial, listOrganizationRolesAction)
    const { submit, change } = useConsoleChange(reload)
    const create = useRoleCreate(submit)

    if (isBuiltInRole(roleId)) return <BuiltInRoleView role={roleId} data={data} color={brand.color} />

    // Once deleted, it stays on screen until the list opens.
    const role = [...data.roles, ...initial.roles].find(candidate => candidate.id === roleId)
    if (!role) return null

    const update = (next: Pick<OrganizationRoleTemplate, 'name' | 'permissions'>) => {
        const undo = expect(current => withRole(current, roleId, { ...next, reach: { kind: 'all' } }))
        return change(() => updateOrganizationRoleAction(roleId, roleInput(next)), undo)
    }

    const setLevel = async ({ name }: OrganizationRoleTemplate, { group, level, permissions }: LevelChange) => {
        if ((await update({ name, permissions })).ok) track('org_role_level_changed', { group, level })
    }

    const rename = async ({ permissions, name: before }: OrganizationRoleTemplate, name: string) => {
        if (name !== before && (await update({ name, permissions })).ok) track('org_role_renamed', {})
    }

    const remove = async ({ name }: OrganizationRoleTemplate) => {
        const people = holdersOf(data.people, roleId).length
        const result = await change(() => deleteOrganizationRoleAction(roleId))
        if (!result.ok) return
        track('org_role_deleted', { people })
        toast.success(t('consoleRoles.done.deleted', { name, count: people }))
        router.push(CONSOLE_SECTIONS.roles!)
    }

    const give = async ({ id, name }: OrganizationRoleTemplate, person: ClientPerson) => {
        const undo = expect(current => withHeld(current, person, { ref: id, kind: 'organization', name }))
        const result = await change(() => giveOrganizationRoleAction(person.workspaceId, person.id, id), undo)
        if (!result.ok) return
        track('org_role_person_added', { role_kind: 'organization', previous_role_kind: person.role.kind, via: 'search' })
        toast.success(t('consoleRoles.done.given', { role: name, name: person.name || t('people.unknown') }))
    }

    const reset = async (person: ClientPerson) => {
        const undo = expect(current => withHeld(current, person, MEMBER))
        const result = await change(() => resetOrganizationPersonRoleAction(person.workspaceId, person.id), undo)
        if (!result.ok) return
        track('org_role_person_reset', { role_kind: person.role.kind, became: 'member' })
        toast.success(t('consoleRoles.done.reset', { name: person.name || t('people.unknown') }))
    }

    return (
        <RoleView
            role={role}
            data={data}
            block={block}
            onLevel={(shown, next) => void setLevel(shown, next)}
            onRename={(shown, name) => void rename(shown, name)}
            onCreate={copy => void create(copy)}
            onDelete={shown => void remove(shown)}
            onGive={(shown, person) => void give(shown, person)}
            onReset={person => void reset(person)}
        />
    )
}
