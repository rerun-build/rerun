'use client'

import { useUiDirection } from '@rerun/ui/locale'
import type { PointerEvent, RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef } from 'react'

import { ResizeLine } from '@/components/layout/SidePanelResizeHandle'
import { type ForemanPlacement, FOREMAN_DOCK_DEFAULT_WIDTH, clampForemanDockWidth } from '@/lib/foreman-layout'
import { cn } from '@/lib/utils'
import { useBoardCoverStore } from '@/stores/board-cover.store'
import { useForemanStore } from '@/stores/foreman.store'

type ResizeState = { pointerId: number; startX: number; startWidth: number; width: number; release: () => void }

/**
 * The dock's inner edge, placed on the gutter that separates it from the board. During the gesture the
 * width does not go through React: it is written to --foreman-dock-w on the frame, which the grid
 * track, the panel and the ghost all read, and the track transition is cut so it follows the pointer.
 * Releasing stores it in the placement.
 */
export function ForemanDockResizeHandle({ panelRef, placement }: { panelRef: RefObject<HTMLDivElement | null>; placement: ForemanPlacement & { mode: 'dock' } }) {
    const t = useTranslations('foreman')
    const resizeRef = useRef<ResizeState | null>(null)
    const growsLeft = (placement.side === 'right') === (useUiDirection() === 'ltr')

    const splitOf = () => panelRef.current?.closest<HTMLElement>('[data-foreman-split]') ?? null
    const gridOf = () => panelRef.current?.closest<HTMLElement>('[data-foreman-grid]') ?? null

    useEffect(
        () => () => {
            const resize = resizeRef.current
            if (!resize) return
            resizeRef.current = null
            panelRef.current?.closest<HTMLElement>('[data-foreman-grid]')?.style.removeProperty('transition')
            resize.release()
        },
        [panelRef]
    )

    const commit = (dockWidth: number) => useForemanStore.getState().setPlacement({ ...placement, dockWidth })

    const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || resizeRef.current) return
        const panel = panelRef.current
        if (!panel) return
        event.preventDefault()
        const width = panel.getBoundingClientRect().width
        resizeRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: width, width, release: useBoardCoverStore.getState().cover() }
        gridOf()?.style.setProperty('transition', 'none')
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.setAttribute('data-dragging', 'true')
    }

    const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
        const resize = resizeRef.current
        if (!resize || resize.pointerId !== event.pointerId) return
        const dx = event.clientX - resize.startX
        resize.width = clampForemanDockWidth(resize.startWidth + (growsLeft ? -dx : dx), window.innerWidth)
        splitOf()?.style.setProperty('--foreman-dock-w', `${resize.width}px`)
    }

    const finishResize = (event: PointerEvent<HTMLDivElement>) => {
        const resize = resizeRef.current
        if (!resize || resize.pointerId !== event.pointerId) return
        resizeRef.current = null
        event.currentTarget.setAttribute('data-dragging', 'false')
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
        gridOf()?.style.removeProperty('transition')
        resize.release()
        commit(resize.width)
    }

    return (
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t('resize')}
            data-dragging="false"
            className={cn(
                'group/resize absolute inset-y-0 z-30 hidden w-2 cursor-col-resize touch-none md:block',
                placement.side === 'right' ? 'start-0' : 'end-0'
            )}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishResize}
            onPointerCancel={finishResize}
            onLostPointerCapture={finishResize}
            onDoubleClick={() => commit(clampForemanDockWidth(FOREMAN_DOCK_DEFAULT_WIDTH, window.innerWidth))}
        >
            <ResizeLine className="start-1" />
        </div>
    )
}
