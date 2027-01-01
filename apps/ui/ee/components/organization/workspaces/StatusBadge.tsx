'use client'

import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { isBusy, type ConsoleWorkspace } from '../types'
import { badgeToneOf, standingOf } from './standing'

// The word of its filter. Put away, or on its way there or back, it says which.
export function StatusBadge({ workspace }: { workspace: ConsoleWorkspace }) {
    const t = useTranslations('organization')
    const { status } = workspace
    return (
        <Badge size="sm" tone={badgeToneOf(workspace)} glow={false} animated={isBusy(status) || status === 'provisioning'} className="shrink-0">
            {isBusy(status) || status === 'suspended' ? t(`status.${status}`) : t(`workspaces.filters.${standingOf(workspace)}`)}
        </Badge>
    )
}
