// @vitest-environment happy-dom
import { act, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AppSlug } from '@rerun/cloud/apps'
import { useAppAccounts, useVaultSignedOut, WorkspaceMenuReadsProvider, type WorkspaceMenuReads } from './WorkspaceMenuReads'

const session = vi.hoisted(() => ({ workspaceId: 7 as number | null }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: session.workspaceId === null ? null : { id: session.workspaceId } }) }))

type Counted = Partial<Record<AppSlug, number>>
const LINKEDIN = 'linkedin' as AppSlug

function Counts({ readByMenu, countedByMenu }: { readByMenu: number | null; countedByMenu: Counted }) {
    const vault = useVaultSignedOut(readByMenu)
    const apps = useAppAccounts(countedByMenu)
    return <output>{JSON.stringify({ vault, apps })}</output>
}

let container: HTMLDivElement

async function shown(reads: WorkspaceMenuReads, readByMenu: number | null = null, countedByMenu: Counted = {}) {
    const root = createRoot(container)
    await act(async () => {
        root.render(
            <WorkspaceMenuReadsProvider reads={reads}>
                <Suspense fallback={null}>
                    <Counts readByMenu={readByMenu} countedByMenu={countedByMenu} />
                </Suspense>
            </WorkspaceMenuReadsProvider>,
        )
    })
    const read = JSON.parse(container.querySelector('output')?.textContent ?? 'null')
    act(() => root.unmount())
    return read
}

const readFor = (workspaceId: number): WorkspaceMenuReads => ({ workspaceId, vaultSignedOut: Promise.resolve(2), appAccounts: Promise.resolve({ [LINKEDIN]: 1 }) })

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    session.workspaceId = 7
    container = document.createElement('div')
    document.body.appendChild(container)
})

afterEach(() => container.remove())

describe('the reads of the dashboard layout in the workspace menu', () => {
    it('stand in until the menu reads for itself, when the layout read them for the workspace of the tab', async () => {
        expect(await shown(readFor(7))).toEqual({ vault: 2, apps: { linkedin: 1 } })
    })

    it('are left out when the layout read them for another workspace than the one the tab is on', async () => {
        session.workspaceId = 9
        expect(await shown(readFor(7))).toEqual({ vault: 0, apps: {} })
    })

    it('are left out until the tab knows its workspace', async () => {
        session.workspaceId = null
        expect(await shown(readFor(7))).toEqual({ vault: 0, apps: {} })
    })

    it('give way to what the menu counted since', async () => {
        expect(await shown(readFor(7), 0, { [LINKEDIN]: 3 })).toEqual({ vault: 0, apps: { linkedin: 3 } })
    })
})
