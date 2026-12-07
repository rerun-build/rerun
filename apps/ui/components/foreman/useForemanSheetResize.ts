'use client'

import type { RefObject } from 'react'

import { useSheetResize } from '@/components/layout/useSheetResize'
import { loadForemanSheetDetent, rememberForemanSheetDetent } from '@/lib/foreman-open'
import { useForemanStore } from '@/stores/foreman.store'

const closeForeman = () => useForemanStore.getState().close()

/** Without a stored snap point, the Foreman sheet is as tall as its content (see `useForemanSheetHeight`). */
export function useForemanSheetResize({ panelRef }: { panelRef: RefObject<HTMLDivElement | null> }) {
    return useSheetResize({
        panelRef,
        dragVar: '--foreman-sheet-drag-h',
        detentVar: '--foreman-sheet-detent-h',
        loadDetent: loadForemanSheetDetent,
        rememberDetent: rememberForemanSheetDetent,
        onDismiss: closeForeman,
    })
}
