'use client'

import { createOrganizationRoleAction, deleteOrganizationRoleAction, listOrganizationRolesAction, updateOrganizationRoleAction } from '@/ee/actions/organization-roles.actions'
import type { ConsoleRoles } from '@/ee/services/organization-roles.service'

import { useWriteBlock } from './ConsoleProvider'
import { RolesView } from './RolesView'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

export function RolesScreen({ initial }: { initial: ConsoleRoles }) {
    const block = useWriteBlock()
    const { data, expect, reload } = useConsoleData<ConsoleRoles>(initial, listOrganizationRolesAction)
    const { change } = useConsoleChange(reload)

    return (
        <RolesView
            roles={data.roles}
            workspaces={data.workspaces}
            features={data.features}
            block={block}
            onCreate={role => void change(() => createOrganizationRoleAction(role))}
            onChange={(role, next) => {
                const undo = expect(current => ({ ...current, roles: current.roles.map(other => (other.id === role.id ? { ...other, ...next } : other)) }))
                void change(() => updateOrganizationRoleAction(role.id, next), undo)
            }}
            onDelete={role => {
                const undo = expect(current => ({ ...current, roles: current.roles.filter(other => other.id !== role.id) }))
                void change(() => deleteOrganizationRoleAction(role.id), undo)
            }}
        />
    )
}
