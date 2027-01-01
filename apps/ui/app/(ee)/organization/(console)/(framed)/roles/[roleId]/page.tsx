import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { redirect } from 'next/navigation'
import { cache } from 'react'

import { isBuiltInRole } from '@/ee/components/organization/roles/roles'
import { RoleScreen } from '@/ee/components/organization/roles/RoleScreen'
import { openConsole } from '@/ee/lib/organizations/console.server'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { loadConsoleRoles } from '@/ee/services/organization-people.service'

type RolePageProps = { params: Promise<{ roleId: string }> }

// The title of the tab and the page read the same roles.
const readRoles = cache(async () => loadConsoleRoles(await openConsole()))

export async function generateMetadata({ params }: RolePageProps): Promise<Metadata> {
    const { roleId } = await params
    if (isBuiltInRole(roleId)) {
        const t = await getTranslations('dialogs.roles.defaults')
        return { title: t(`${roleId}.name`) }
    }
    const { roles } = await readRoles()
    return { title: roles.find(role => role.id === roleId)?.name }
}

// A role that is gone leads back to the ones there are.
export default async function RolePage({ params }: RolePageProps) {
    const { roleId } = await params
    const initial = await readRoles()
    if (!isBuiltInRole(roleId) && !initial.roles.some(role => role.id === roleId)) redirect(CONSOLE_SECTIONS.roles!)
    return <RoleScreen key={roleId} roleId={roleId} initial={initial} />
}
