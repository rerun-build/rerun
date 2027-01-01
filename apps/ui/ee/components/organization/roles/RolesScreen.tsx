'use client'

import { track } from '@rerun/analytics/client'
import { useEffect } from 'react'

import { listOrganizationRolesAction } from '@/ee/actions/organization-roles.actions'
import type { ConsoleRoles } from '@/ee/services/organization-people.service'

import { useWriteBlock } from '../ConsoleProvider'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { RolesView } from './RolesView'
import { useRoleCreate } from './useRoleCreate'

export function RolesScreen({ initial }: { initial: ConsoleRoles }) {
    const block = useWriteBlock()
    const { data, reload } = useConsoleData<ConsoleRoles>(initial, listOrganizationRolesAction)
    const { submit } = useConsoleChange(reload)
    const create = useRoleCreate(submit)
    useEffect(() => track('org_roles_viewed', {}), [])
    return <RolesView data={data} block={block} onCreate={role => void create(role)} />
}
