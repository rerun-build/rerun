'use client'

import { useTranslations } from 'next-intl'

import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { CirclePlusIcon, GridIcon } from '@/lib/icons'
import { useBuilderDialogsStore } from '@/stores/builder-dialogs.store'

/** The two rows behind a "+" alone on its corner (the narrow board, the phone's Home): from scratch, or from the library. */
export function CreateCoworkerItems() {
    const t = useTranslations('builder.toolbar')
    const openNewAgent = useBuilderDialogsStore(s => s.openNewAgent)
    const openLibrary = useBuilderDialogsStore(s => s.openLibrary)

    return (
        <>
            <DropdownMenuItem onSelect={openNewAgent} className="gap-2 whitespace-nowrap">
                <CirclePlusIcon className="size-4" />
                {t('newCoworker')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openLibrary()} className="gap-2 whitespace-nowrap">
                <GridIcon className="size-4" />
                {t('template')}
            </DropdownMenuItem>
        </>
    )
}
