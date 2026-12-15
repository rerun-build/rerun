'use client'

import { SkeletonRows } from '@/components/ui/skeleton'
import { useBoardStore } from '@/stores/board.store'
import dynamic from 'next/dynamic'
import { useMemo } from 'react'
import { createStore } from 'zustand/vanilla'
import type { Draft } from './entries'

const WorkspacePages = dynamic(() => import('./WorkspacePages').then(module => module.WorkspacePages), {
    loading: () => <SkeletonRows className="flex-1 p-4" />,
})

// The selection and an unfinished note outlive a trip to a chat or a layout change.
// Scope them to this workspace mount and keep typing out of the board's render path.
function createNotebook() {
    return createStore<{ selected: string | null; draft: Draft | null }>(() => ({ selected: null, draft: null }))
}

export type Notebook = ReturnType<typeof createNotebook>

export function useWorkspacePage(workspaceId: number | undefined, inline: boolean) {
    const page = useBoardStore(s => s.workspacePage)
    const setPage = useBoardStore(s => s.setWorkspacePage)
    const notebook = useMemo(() => workspaceId ? createNotebook() : null, [workspaceId])
    if (!workspaceId || !notebook || !page || page === 'map') return null
    return <WorkspacePages key={workspaceId} workspaceId={workspaceId} page={page} onPage={setPage} inline={inline} notebook={notebook} />
}
