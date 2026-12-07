'use client'

import { useRouter } from 'next/navigation'

import { loadOrganizationBrandAction, updateOrganizationBrandAction } from '@/ee/actions/organization.actions'
import type { OrganizationBrandSettings } from '@/ee/services/organization-settings.service'

import { BrandView, type CoworkerImagesDraft } from './BrandView'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import type { BrandFields } from './types'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

function formOf(fields: BrandFields, icon: File | null, images: CoworkerImagesDraft | null): FormData {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, value)
    if (icon) form.append('icon', icon)
    if (images) {
        form.append('coworkerImages', JSON.stringify(images.library.map(({ id, name }) => ({ id, name }))))
        for (const { id, file } of images.library) if (file) form.append(`coworkerImage:${id}`, file)
        if (images.chiefOfStaff) form.append('chiefOfStaffImage', images.chiefOfStaff)
    }
    return form
}

export function BrandScreen({ initial }: { initial: OrganizationBrandSettings }) {
    const router = useRouter()
    const { brand } = useConsole()
    const block = useWriteBlock('owner')
    const { data, reload } = useConsoleData(initial, loadOrganizationBrandAction)
    const { submit } = useConsoleChange(reload)

    return (
        <BrandView
            {...data}
            brand={brand}
            block={block}
            onSave={async (fields, icon, images) => {
                const result = await submit(() => updateOrganizationBrandAction(formOf(fields, icon, images)))
                // The console wears the brand too.
                if (result.ok) router.refresh()
                return result
            }}
        />
    )
}
