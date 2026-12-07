'use client'

import { AppsMenuSection } from '@rerun/cloud/apps.client'
import type { AppSlug } from '@rerun/cloud/apps'
import { useAppAccounts } from '@/components/layout/WorkspaceMenuReads'
import { Suspense } from 'react'

function AppsWithAccounts({ apps, countedByMenu, onOpen }: { apps: AppSlug[]; countedByMenu: Partial<Record<AppSlug, number>>; onOpen: (slug: AppSlug) => void }) {
    const counts = useAppAccounts(countedByMenu)
    const shown = apps.filter(slug => (counts[slug] ?? 0) > 0)
    return shown.length > 0 ? <AppsMenuSection apps={shown} onOpen={onOpen} /> : null
}

// The apps that have at least one account, counted by the dashboard layout until the menu counts again.
export function WorkspaceMenuApps(props: { apps: AppSlug[]; countedByMenu: Partial<Record<AppSlug, number>>; onOpen: (slug: AppSlug) => void }) {
    return (
        <Suspense fallback={null}>
            <AppsWithAccounts {...props} />
        </Suspense>
    )
}
