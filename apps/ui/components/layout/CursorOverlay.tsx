'use client'

import { useCursors, type CursorStore } from '@/supabase/useTeamCursors'
import { CursorOverlay as SharedCursorOverlay } from '@rerun/ui/cursors'
import { useMemo } from 'react'

export function CursorOverlay({ cursors: store, zoom }: { cursors: CursorStore; zoom: number }) {
    const cursors = useCursors(store)
    const shown = useMemo(() => cursors.map(c => ({ ...c, id: c.userId })), [cursors])
    return <SharedCursorOverlay cursors={shown} zoom={zoom} />
}
