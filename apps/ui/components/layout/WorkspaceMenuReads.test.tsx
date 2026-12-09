// @vitest-environment happy-dom
import { act, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useVaultSignedOut, WorkspaceMenuReadsProvider, type WorkspaceMenuReads } from './WorkspaceMenuReads'

const session = vi.hoisted(() => ({ workspaceId: 7 as number | null }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: session.workspaceId === null ? null : { id: session.workspaceId } }) }))

function Counts({ readByMenu }: { readByMenu: number | null }) {
    const vault = useVaultSignedOut(readByMenu)
    return <output>{JSON.stringify({ vault })}</output>
}

let container: HTMLDivElement

async function shown(reads: WorkspaceMenuReads, readByMenu: number | null = null) {
    const root = createRoot(container)
    await act(async () => {
        root.render(
            <WorkspaceMenuReadsProvider reads={reads}>
                <Suspense fallback={null}>
                    <Counts readByMenu={readByMenu} />
                </Suspense>
            </WorkspaceMenuReadsProvider>,
        )
    })
    const read = JSON.parse(container.querySelector('output')?.textContent ?? 'null')
    act(() => root.unmount())
    return read
}

const readFor = (workspaceId: number): WorkspaceMenuReads => ({ workspaceId, vaultSignedOut: Promise.resolve(2) })

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    session.workspaceId = 7
    container = document.createElement('div')
    document.body.appendChild(container)
})

afterEach(() => container.remove())

describe('the reads of the dashboard layout in the workspace menu', () => {
    it('stand in until the menu reads for itself, when the layout read them for the workspace of the tab', async () => {
        expect(await shown(readFor(7))).toEqual({ vault: 2 })
    })

    it('are left out when the layout read them for another workspace than the one the tab is on', async () => {
        session.workspaceId = 9
        expect(await shown(readFor(7))).toEqual({ vault: 0 })
    })

    it('are left out until the tab knows its workspace', async () => {
        session.workspaceId = null
        expect(await shown(readFor(7))).toEqual({ vault: 0 })
    })

    it('give way to what the menu counted since', async () => {
        expect(await shown(readFor(7), 0)).toEqual({ vault: 0 })
    })
})
