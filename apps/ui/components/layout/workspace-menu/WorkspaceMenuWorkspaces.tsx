'use client'

import { WorkspaceSwitchItems } from '@/components/layout/WorkspaceSwitchItems'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { PlusIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'

export function WorkspaceMenuWorkspaces({ managed, onCreate }: { managed: boolean; onCreate: () => void }) {
    const t = useTranslations('layout.workspaceMenu')
    return (
        <>
            <WorkspaceSwitchItems />
            {!managed && (
                <DropdownMenuItem onSelect={onCreate} className="gap-2 text-muted-foreground">
                    <PlusIcon className="size-4" />
                    {t('newWorkspace')}
                </DropdownMenuItem>
            )}
        </>
    )
}
