'use client'

import { createContext, use, useContext, type ReactNode } from 'react'

import { useSession } from '@/supabase/session/SessionProvider'
import type { AppSlug } from '@rerun/cloud/apps'

// What the workspace menu shows the first time it opens, read by the dashboard layout with the page
// instead of by a server action from the menu on every page. Promises: the page never waits for them,
// and the menu reads them again each time it opens. `workspaceId` is the workspace the layout read
// them for: the one stored on the account, which a tab pinned to another workspace is not on.
export type WorkspaceMenuReads = {
    workspaceId: number | null
    vaultSignedOut: Promise<number>
    appAccounts: Promise<Partial<Record<AppSlug, number>>>
}

// Outside the dashboard (the brand kit reuses the menu): nothing waiting, no app.
const NOTHING_READ: WorkspaceMenuReads = { workspaceId: null, vaultSignedOut: Promise.resolve(0), appAccounts: Promise.resolve({}) }

const WorkspaceMenuReadsContext = createContext<WorkspaceMenuReads>(NOTHING_READ)

export function WorkspaceMenuReadsProvider({ reads, children }: { reads: WorkspaceMenuReads; children: ReactNode }) {
    return <WorkspaceMenuReadsContext.Provider value={reads}>{children}</WorkspaceMenuReadsContext.Provider>
}

// The layout's reads, or nothing when they belong to another workspace than the tab's.
function useLayoutReads(): WorkspaceMenuReads {
    const reads = useContext(WorkspaceMenuReadsContext)
    const { workspace } = useSession()
    return reads.workspaceId === (workspace?.id ?? null) ? reads : NOTHING_READ
}

// The Vault entries waiting on a sign-in: what the menu read itself since it opened, the layout's count
// until then.
export function useVaultSignedOut(readByMenu: number | null): number {
    const { vaultSignedOut } = useLayoutReads()
    return readByMenu ?? use(vaultSignedOut)
}

// The accounts of each app: the layout's counts, with what the menu counted again since on top.
export function useAppAccounts(countedByMenu: Partial<Record<AppSlug, number>>): Partial<Record<AppSlug, number>> {
    const { appAccounts } = useLayoutReads()
    return { ...use(appAccounts), ...countedByMenu }
}
