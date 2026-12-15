'use client'

import type { KeyboardEvent, PointerEvent, RefObject } from 'react'
import { useCallback, useEffect, useRef } from 'react'

import { SIDE_PANEL_WIDTH, clampSidePanelWidth, getSidePanelMaxWidth, loadSidePanelWidth, saveSidePanelWidth, type PanelWidthConfig } from '@/lib/side-panel-width'
import { useUiDirection } from '@rerun/ui/locale'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'

const KEYBOARD_RESIZE_STEP = 32

type DragState = {
    pointerId: number
    startX: number
    startWidth: number
    currentWidth: number
}

type DocumentStyles = {
    cursor: string
    userSelect: string
}

type SidePanelResizeHandleProps = {
    panelRef: RefObject<HTMLElement | null>
    config?: PanelWidthConfig
    widthVar?: string
    // The panel's edge the handle sits on, as laid out in a left-to-right language (a right-to-left one
    // mirrors it): dragging away from the panel widens it.
    edge?: 'left' | 'right'
    // Where `widthVar` is written, when something beside the panel also reads it.
    varTarget?: (panel: HTMLElement) => HTMLElement
    className?: string
}

// The grip on a panel's edge. `config` and `widthVar` say which panel: the board's side panel by
// default, whose width the agent panel and every other side panel share.
export function SidePanelResizeHandle({ panelRef, config = SIDE_PANEL_WIDTH, widthVar = '--side-panel-width', edge: readingEdge = 'left', varTarget, className }: SidePanelResizeHandleProps) {
    const edge = useUiDirection() === 'rtl' ? (readingEdge === 'left' ? 'right' : 'left') : readingEdge
    const t = useTranslations('layout.sidePanel')
    const handleRef = useRef<HTMLDivElement>(null)
    const dragRef = useRef<DragState | null>(null)
    const documentStylesRef = useRef<DocumentStyles | null>(null)
    const widening = edge === 'right' ? 1 : -1

    const targetOf = useCallback((panel: HTMLElement) => (varTarget ? varTarget(panel) : panel), [varTarget])

    const syncAria = useCallback((width: number) => {
        const handle = handleRef.current
        if (!handle) return
        handle.setAttribute('aria-valuemin', String(config.min))
        handle.setAttribute('aria-valuemax', String(getSidePanelMaxWidth(window.innerWidth, config)))
        handle.setAttribute('aria-valuenow', String(Math.round(width)))
    }, [config])

    const applyWidth = useCallback((width: number) => {
        const clamped = clampSidePanelWidth(width, window.innerWidth, config)
        const panel = panelRef.current
        if (panel) targetOf(panel).style.setProperty(widthVar, `${clamped}px`)
        syncAria(clamped)
        return clamped
    }, [panelRef, syncAria, config, widthVar, targetOf])

    const restoreDocumentStyles = useCallback(() => {
        if (!documentStylesRef.current) return
        document.body.style.cursor = documentStylesRef.current.cursor
        document.body.style.userSelect = documentStylesRef.current.userSelect
        documentStylesRef.current = null
    }, [])

    const finishResize = useCallback((pointerId: number, persist = true) => {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== pointerId) return

        dragRef.current = null
        const handle = handleRef.current
        handle?.setAttribute('data-dragging', 'false')
        if (handle?.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
        if (panelRef.current) targetOf(panelRef.current).removeAttribute('data-resizing')
        restoreDocumentStyles()

        if (persist) saveSidePanelWidth(drag.currentWidth, window.innerWidth, config)
    }, [restoreDocumentStyles, config, panelRef, targetOf])

    useEffect(() => {
        applyWidth(loadSidePanelWidth(window.innerWidth, config))
        const mountedHandle = handleRef.current
        const mountedTarget = panelRef.current ? targetOf(panelRef.current) : null

        let frame: number | null = null
        // The stored width, bounded again by the new window: shrinking it never leaves the panel over its share.
        const fitToWindow = () => {
            if (frame !== null) cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => {
                frame = null
                if (!dragRef.current) applyWidth(loadSidePanelWidth(window.innerWidth, config))
            })
        }
        const syncStoredWidth = (event: StorageEvent) => {
            if (event.key === config.storageKey) {
                applyWidth(loadSidePanelWidth(window.innerWidth, config))
            }
        }

        window.addEventListener('resize', fitToWindow)
        window.addEventListener('storage', syncStoredWidth)
        return () => {
            window.removeEventListener('resize', fitToWindow)
            window.removeEventListener('storage', syncStoredWidth)
            if (frame !== null) cancelAnimationFrame(frame)

            const drag = dragRef.current
            if (drag) {
                saveSidePanelWidth(drag.currentWidth, window.innerWidth, config)
                mountedTarget?.removeAttribute('data-resizing')
                if (mountedHandle?.hasPointerCapture(drag.pointerId)) mountedHandle.releasePointerCapture(drag.pointerId)
                dragRef.current = null
            }
            restoreDocumentStyles()
        }
    }, [applyWidth, panelRef, restoreDocumentStyles, config, targetOf])

    const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || dragRef.current) return
        const panel = panelRef.current
        if (!panel) return

        event.preventDefault()
        const startWidth = panel.getBoundingClientRect().width
        dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startWidth,
            currentWidth: startWidth,
        }
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.setAttribute('data-dragging', 'true')
        targetOf(panel).setAttribute('data-resizing', '')

        documentStylesRef.current = {
            cursor: document.body.style.cursor,
            userSelect: document.body.style.userSelect,
        }
        document.body.style.cursor = 'col-resize'
        document.body.style.userSelect = 'none'
    }

    const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== event.pointerId) return

        const nextWidth = drag.startWidth + widening * (event.clientX - drag.startX)
        drag.currentWidth = applyWidth(nextWidth)
    }

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const panel = panelRef.current
        if (!panel) return

        const currentWidth = panel.getBoundingClientRect().width
        let nextWidth: number | null = null
        if (event.key === 'ArrowLeft') nextWidth = currentWidth - widening * KEYBOARD_RESIZE_STEP
        if (event.key === 'ArrowRight') nextWidth = currentWidth + widening * KEYBOARD_RESIZE_STEP
        if (event.key === 'Home') nextWidth = config.min
        if (event.key === 'End') nextWidth = getSidePanelMaxWidth(window.innerWidth, config)
        if (nextWidth === null) return

        event.preventDefault()
        saveSidePanelWidth(applyWidth(nextWidth), window.innerWidth, config)
    }

    const resetWidth = () => {
        saveSidePanelWidth(applyWidth(config.defaultWidth), window.innerWidth, config)
    }

    return (
        <div
            ref={handleRef}
            role="separator"
            aria-label={t('resize')}
            aria-orientation="vertical"
            aria-valuemin={config.min}
            data-dragging="false"
            tabIndex={0}
            // On a right edge it stays inside the panel: what sits beside it may clip it, and the panel keeps its scrollbar clear of it.
            className={cn('group/resize absolute inset-y-0 z-10 hidden cursor-col-resize touch-none focus-visible:outline-none md:block', readingEdge === 'right' ? 'end-0 w-2' : '-start-2 w-4', className)}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={event => finishResize(event.pointerId)}
            onPointerCancel={event => finishResize(event.pointerId)}
            onLostPointerCapture={event => finishResize(event.pointerId)}
            onKeyDown={handleKeyDown}
            onDoubleClick={resetWidth}
        >
            {/* Drawn over the panel's own border: its last pixel on a right edge, its first one on a left edge. */}
            <ResizeLine className={readingEdge === 'right' ? 'end-0' : 'start-2'} />
        </div>
    )
}

// The line a resize handle shows under the pointer, as in Linear: a hairline that fades out toward both
// ends. It reads its state from the handle, a `group/resize`: hover, focus, and `data-dragging="true"` while dragged.
export function ResizeLine({ className }: { className?: string }) {
    return (
        <span
            aria-hidden
            className={cn(
                'pointer-events-none absolute inset-y-0 w-px bg-foreground/50 opacity-0 transition-[opacity,background-color] duration-150 [mask-image:linear-gradient(to_bottom,transparent,black_20%,black_80%,transparent)]',
                'group-hover/resize:opacity-100 group-focus-visible/resize:bg-foreground/80 group-focus-visible/resize:opacity-100 group-data-[dragging=true]/resize:bg-foreground/80 group-data-[dragging=true]/resize:opacity-100',
                className
            )}
        />
    )
}
