'use client'

import { WorkspaceSwitchItems } from '@/components/layout/WorkspaceSwitchItems'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { workspaceIconSrc, workspaceLetterIcon } from '@/lib/workspace/letter-icon'
import { useSession } from '@/supabase/session/SessionProvider'
import { WorkspacePill } from '@rerun/ui/chrome'
import { Skeleton } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

// The board's workspace pill, over the onboarding of a new workspace: someone who created it by
// mistake goes back to the workspace they were in, instead of being held on its welcome steps. Its
// row is decided on the server, so until the session has loaded the pill holds its place.
export function WelcomeWorkspaceSwitcher() {
    const t = useTranslations('layout.workspaceMenu')
    const { workspace, workspaces } = useSession()
    if (!workspace || workspaces.length === 0) return <Skeleton className="h-(--chrome-size) w-40 rounded-full" />

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <WorkspacePill className="max-w-full shrink" name={workspace.name || t('defaultName')} iconUrl={workspaceIconSrc(workspace)} fallbackIconUrl={workspaceLetterIcon(workspace.name)} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="bottom" className="w-60 max-h-[calc(100dvh-5rem)] overflow-y-auto">
                <WorkspaceSwitchItems />
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
