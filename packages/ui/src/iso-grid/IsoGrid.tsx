'use client'

import { memo, useId, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { DEFAULT_SPAN, DIAMOND, TILE_H, TILE_W, clampAnchorToRange, containerCellRange, containerContainsTile, isPlaced, placementRefusal, tileZ, tilesOverlap } from './iso'
import type { IsoGridProps, Tile, TileLink, TileToast } from './types'
import { WORLD_OFFSET, containerContainsCell, spanOf, tileBox, type Cell } from './board-geometry'
import { NO_INSET, SVG_HALF_H, SVG_HALF_W } from './camera'
import { TileBlock } from './components/TileBlock'
import { TileResultsCard } from './components/TileResultsCard'
import { TileStatusBubble } from './components/TileStatusBubble'
import { TileToastBubble } from './components/TileToastBubble'
import { TileLinks } from './components/TileLinks'
import { BeamRing } from './components/BeamRing'
import { ContainerBlock } from './components/ContainerBlock'
import { ContainerDrawPreview } from './components/ContainerDrawPreview'
import { ContainerAddHandles } from './components/ContainerAddHandles'
import { BuddyZoomProvider, detailZoom } from './components/buddy/buddy-zoom'
import { useBoardCoords } from './hooks/useBoardCoords'
import { useBoardTouch } from './hooks/useBoardTouch'
import { useContainerDrawing } from './hooks/useContainerDrawing'
import { useContainerManipulation } from './hooks/useContainerManipulation'
import { useIsoCamera } from './hooks/useIsoCamera'
import { usePlacement } from './hooks/usePlacement'
import { useTileDrag } from './hooks/useTileDrag'
import { usePrefersReducedMotion } from '../motion'
import { useOnScreen } from './hooks/useOnScreen'
import { CanvasViewControls } from '../CanvasViewControls'
import { useKitTranslations } from '../locale'

const DEFAULT_MASK = 'radial-gradient(ellipse 70% 70% at 50% 50%, black 60%, transparent 100%)'
const DEFAULT_DRAW_COLOR = '#3b82f6'

// Same reason as WORLD_OFFSET: a `= []` default in the destructuring creates a new array on every
// render and breaks the memoization of the children of every consumer that omits the prop.
const NO_LINKS: TileLink[] = []
const NO_TOASTS: TileToast[] = []

// The motion of the world layer, shared by the framing buttons and the driven camera.
const CAMERA_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
// Default for a change of `camera`: much longer than a click on zoom+, because it is not an
// adjustment but a move of the scene, which the eye must be able to follow from one shot to the next.
const DEFAULT_CAMERA_TRANSITION_MS = 620

// Thickness of the floor line, in screen pixels: the world layer being scaled by `zoom`, a
// thickness in world units would render on half a pixel as soon as one zooms out and the floor would
// disappear. 0.9 is exactly 0.5 world unit at the default desktop zoom (1.8), the historical
// rendering; the floor makes sure it only ever gets thicker.
const FLOOR_LINE_PX = 0.9
const FLOOR_LINE_MIN = 0.5

const INVALID_DROP_COLOR = '#ef4444'

export const IsoGrid = memo(function IsoGrid(props: IsoGridProps) {
    const t = useKitTranslations()
    const {
        tiles,
        containers,
        liveLinks = NO_LINKS,
        toasts = NO_TOASTS,
        selectedTileId = null,
        selectedContainerId = null,
        placingTileId = null,
        placing = false,
        placingTile,
        placementContainerId = null,
        clampPlacementToContainer = false,
        mode = 'select',
        showLinks,
        worldAnchor = { left: '50%', top: '50%' },
        initialPan = { x: 0, y: 0 },
        initialZoomDesktop = 1.8,
        initialZoomMobile = 1.0,
        initialCamera = null,
        camera = null,
        cameraTransitionMs = DEFAULT_CAMERA_TRANSITION_MS,
        fitToContent = false,
        recenterSignal,
        frameInset = NO_INSET,
        focusRequest = null,
        viewRequest = null,
        mask = DEFAULT_MASK,
        drawColor = DEFAULT_DRAW_COLOR,
        canDraw = true,
        className,
        paused = false,
        closesEyesAtRest = false,
        scrollGestures = true,
        locked = false,
        showViewControls = false,
        viewControlsPlacement = 'bottom-right',
        viewControlsClassName,
        onTileSelect,
        onContainerSelect,
        onConfirmPlacement,
        onPlacementRefused,
        onTileMove,
        onTileMoveRefused,
        onTileContextMenu,
        onResizeContainerLocal,
        onResizeContainerCommit,
        onResizingContainerChange,
        onContainerMove,
        onCreateContainerRequest,
        onContainerAdd,
        containerAddPreview,
        containerAddLabel,
        onContainerContextMenu,
        onCameraChange,
        onToastExpire,
        onPointerWorldMove,
        worldOverlay,
    } = props

    // An interaction is active as soon as a callback is given. Otherwise the grid is read-only (pan
    // and zoom only).
    const interactive = !!(onTileSelect || onContainerSelect || onTileMove || onConfirmPlacement || onCreateContainerRequest || onContainerAdd || onContainerContextMenu || onTileContextMenu || onResizeContainerLocal || onContainerMove)

    const gestures = scrollGestures && !locked

    const reducedMotion = usePrefersReducedMotion()

    const containerRef = useRef<HTMLDivElement>(null)
    const onScreen = useOnScreen(containerRef)

    const placedTiles = useMemo(() => tiles.filter(t => isPlaced(t.position)), [tiles])

    const { zoom, pan, anchorFrac, animating, transitionMs, isPanning, startPan, panWithPointer, endPan, panByTouch, zoomByPinch, zoomIn, zoomOut, recenterView } = useIsoCamera({
        containerRef,
        tiles,
        placedTiles,
        containers,
        worldAnchor,
        initialPan,
        initialZoomDesktop,
        initialZoomMobile,
        initialCamera,
        camera,
        cameraTransitionMs,
        fitToContent,
        recenterSignal,
        frameInset,
        focusRequest,
        viewRequest,
        showViewControls,
        gestures,
        locked,
        onCameraChange,
    })

    const [hoverCell, setHoverCell] = useState<Cell | null>(null)
    const [hoverTileId, setHoverTileId] = useState<string | null>(null)

    const { getGridCoordsFromClient, getTileFromClient, getWorldCoords, getTileAnchorFromClient, getGridCoords } = useBoardCoords(containerRef, zoom, pan, anchorFrac)

    const { placementActive, placementTargets, placeSpan, placeStyle, resolvePlacementAtClientPoint } = usePlacement({
        tiles,
        containers,
        placingTileId,
        placing,
        placingTile,
        placementContainerId,
        clampPlacementToContainer,
        getTileAnchorFromClient,
    })

    const { dragState, dragGhostCell, dragTargetContainerId, pressTile, promotePendingTile, dragTileTo, releasePendingTile, dropTile } = useTileDrag({
        tiles,
        containers,
        onTileSelect,
        onContainerSelect,
        onTileMove,
        onTileMoveRefused,
        getTileAnchorFromClient,
    })

    const { drawStart, drawEnd, startDrawing, extendDrawing, finishDrawing } = useContainerDrawing(canDraw, onCreateContainerRequest)

    const {
        hoverContainerId,
        addSide,
        addSidesByContainer,
        handleAddSideHover,
        handleContainerAdd,
        boxDrag,
        boxDrop,
        settlingContainerId,
        holdPoint,
        hoverGripId,
        resizeState,
        hoverHandle,
        pressResizeHandle,
        pressGrip,
        promotePendingBox,
        dragBoxTo,
        hoverGripAt,
        hoverHandleAt,
        hoverContainerAt,
        resizeTo,
        releasePendingBox,
        releaseBoxDrag,
        releaseResize,
        clearHover,
        touchGrab,
    } = useContainerManipulation({
        tiles,
        containers,
        selectedContainerId,
        locked,
        mode,
        placementActive,
        onTileSelect,
        onContainerSelect,
        onContainerMove,
        onContainerAdd,
        containerAddPreview,
        onResizeContainerLocal,
        onResizeContainerCommit,
        onResizingContainerChange,
        getTileFromClient,
        getGridCoordsFromClient,
        getWorldCoords,
        setHoverCell,
    })

    useBoardTouch({
        containerRef,
        enabled: gestures,
        tiles,
        containers,
        placementActive,
        onConfirmPlacement,
        onPlacementRefused,
        onTileSelect,
        onContainerSelect,
        resolvePlacementAtClientPoint,
        getGridCoordsFromClient,
        getTileFromClient,
        setHoverCell,
        panByTouch,
        zoomByPinch,
        touchGrab,
    })

    const handlePointerDown = (e: ReactPointerEvent) => {
        if (e.pointerType === 'touch') return

        setHoverCell(null)

        const cell = getGridCoords(e)
        if (!cell) return

        // Placing a tile: it must fit entirely in a container and not overlap another tile.
        if (placementActive && onConfirmPlacement) {
            const placement = resolvePlacementAtClientPoint(e.clientX, e.clientY)
            if (!placement) return
            if (!placement.refusal) onConfirmPlacement(placement.anchor)
            else if (e.button === 0 && !e.altKey) onPlacementRefused?.(placement.refusal)
            return
        }

        // Explicit pan (middle button or Alt).
        if (e.button === 1 || e.altKey) {
            startPan(e)
            return
        }

        // The real `contextmenu` event opens the host's Radix menu. Here a right click on a target
        // with a menu is only kept from starting a pan before the menu opens.
        if (e.button === 2) {
            if (onTileContextMenu) {
                const t = getTileFromClient(e.clientX, e.clientY, tiles.filter(t => t.selectable !== false))
                if (t) return
            }
            if (onContainerContextMenu) {
                const rightClicked = containers.find(c => containerContainsCell(c, cell))
                if (rightClicked) return
            }
            startPan(e)
            return
        }

        if (mode === 'draw' && onCreateContainerRequest) {
            startDrawing(cell)
            return
        }

        if (pressResizeHandle(e, cell)) return

        if (pressGrip(e, cell)) return

        const clickedTile = onTileSelect || onTileMove ? getTileFromClient(e.clientX, e.clientY, tiles) : undefined
        if (clickedTile && pressTile(e, clickedTile)) return

        const clickedContainer = onContainerSelect ? containers.find(c => containerContainsCell(c, cell)) : undefined
        if (clickedContainer) {
            onContainerSelect?.(clickedContainer.id)
            onTileSelect?.(null)
            return
        }

        // Empty floor: deselect, then pan.
        onTileSelect?.(null)
        onContainerSelect?.(null)
        startPan(e)
    }

    const handlePointerMove = (e: ReactPointerEvent) => {
        if (e.pointerType === 'touch') return

        if (promotePendingTile(e)) return
        if (promotePendingBox(e)) return

        onPointerWorldMove?.(getWorldCoords(e.clientX, e.clientY))

        if (boxDrag) {
            dragBoxTo(getGridCoords(e))
            return
        }

        const cell = getGridCoords(e)
        hoverGripAt(e.clientX, e.clientY, cell)
        const hoverSpan = placementActive ? placeSpan : DEFAULT_SPAN
        const anchor = getTileAnchorFromClient(e.clientX, e.clientY, hoverSpan)
        // The cell highlight is painted above the Boxes: under the pointer of a pill it would cross
        // it.
        const overPill = !placementActive && e.target instanceof Element && !!e.target.closest('.iso-placeholder-label')
        if (overPill) {
            setHoverCell(null)
        } else if (anchor && interactive) {
            const c = placementActive && clampPlacementToContainer ? placementTargets[0] : undefined
            setHoverCell(c ? clampAnchorToRange(containerCellRange(c), hoverSpan, anchor) : anchor)
            setHoverTileId(getTileFromClient(e.clientX, e.clientY, tiles)?.id ?? null)
        }

        const idle = interactive && !isPanning && !dragState && !drawStart && !placementActive
        hoverHandleAt(cell, idle)
        hoverContainerAt(cell, idle)

        if (isPanning) {
            panWithPointer(e.clientX, e.clientY)
            return
        }

        if (dragState) {
            dragTileTo(dragState, e.clientX, e.clientY, cell)
            return
        }

        if (drawStart && cell) {
            extendDrawing(cell)
        }

        resizeTo(cell)
    }

    const handlePointerUp = (e: ReactPointerEvent) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
        endPan()

        if (releasePendingTile(e)) return
        if (releasePendingBox(e)) return
        if (releaseBoxDrag(e)) return
        if (releaseResize()) return
        if (finishDrawing()) return
        dropTile()
    }

    const handleContextMenu = (e: ReactMouseEvent) => {
        const cell = getGridCoords(e)
        if (!cell) {
            e.preventDefault()
            return
        }

        // No preventDefault on a valid target: the event must bubble up to the Radix
        // ContextMenuTrigger, which owns the virtual anchor at the pointer.
        if (onTileContextMenu) {
            const tile = getTileFromClient(e.clientX, e.clientY, tiles.filter(tile => tile.selectable !== false))
            if (tile) {
                onTileContextMenu(tile.id, e.clientX, e.clientY)
                return
            }
        }

        if (onContainerContextMenu) {
            const container = containers.find(container => containerContainsCell(container, cell))
            if (container) {
                onContainerContextMenu(container.id, e.clientX, e.clientY)
                return
            }
        }

        // The floor has no menu of the app and must not show the browser's.
        e.preventDefault()
    }

    const worldOffset = WORLD_OFFSET

    const patternPath = `M ${TILE_W / 2} 0 L ${TILE_W} ${TILE_H / 2} L ${TILE_W / 2} ${TILE_H} L 0 ${TILE_H / 2} Z`

    // One id per grid: `url(#…)` resolves to the first element of the document with that id, so a
    // board opened over another would inherit the line thickness computed for the first one's zoom.
    const floorPatternId = `isoTile-${useId()}`
    const svgHalfW = SVG_HALF_W
    const svgHalfH = SVG_HALF_H

    const resolvedShowLinks = showLinks ?? liveLinks.length > 0

    const engagedHandle = resizeState?.handle ?? hoverHandle

    // Computed here rather than in each block's render: its status bubble renders outside of it, and
    // so has no access to the local hover of a TileBlock.
    const hoveredTile =
        interactive && !dragState && !boxDrag && !placementActive && hoverCell != null
            ? placedTiles.find(t => t.id === hoverTileId)
            : undefined

    const cursorClass = !interactive
        ? locked
            ? 'cursor-default'
            : isPanning
              ? 'cursor-grabbing'
              : 'cursor-grab'
        : boxDrag
          ? 'cursor-grabbing'
          : engagedHandle
          ? // On screen, the top and bottom points of the diamond move vertically, left and right horizontally.
            engagedHandle === 'top' || engagedHandle === 'bottom'
              ? 'cursor-ns-resize'
              : 'cursor-ew-resize'
          : isPanning || dragState
            ? 'cursor-grabbing'
            : hoverGripId
              ? 'cursor-grab'
              : placingTileId || placing
              ? 'cursor-copy'
              : mode === 'draw'
                ? 'cursor-crosshair'
                : 'cursor-default'

    // The live toasts read out to screen readers (the canvas is purely visual).
    const latestToast = toasts.length > 0 ? toasts[toasts.length - 1] : null
    const liveMessage = latestToast
        ? (() => {
              const tile = tiles.find(t => t.id === latestToast.tileId)
              const who = tile?.ariaLabel ?? tile?.style.label
              return who ? `${who}: ${latestToast.message}` : latestToast.message
          })()
        : ''

    return (
        <div className="absolute inset-0">
        {/* The board is a drawing: its geometry, camera and tiles keep one orientation in every language. */}
        <div
            dir="ltr"
            ref={containerRef}
            role={interactive ? 'group' : undefined}
            aria-label={interactive ? t('isoGrid.board') : undefined}
            data-iso-paused={paused || !onScreen ? '' : undefined}
            className={`absolute inset-0 overflow-hidden select-none ${cursorClass}${className ? ` ${className}` : ''}`}
            style={{
                // scrollGestures off: the page's native scroll passes over the grid.
                touchAction: gestures ? 'none' : 'auto',
                ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : {}),
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
                onPointerWorldMove?.(null)
                setHoverCell(null)
                clearHover()
            }}
            onContextMenu={handleContextMenu}
        >
            {interactive && (
                <div className="sr-only" aria-live="polite" aria-atomic="true">
                    {liveMessage}
                </div>
            )}
            <div
                className="absolute pointer-events-none"
                style={{
                    left: worldAnchor.left,
                    top: worldAnchor.top,
                    transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
                    transformOrigin: '0 0',
                    transition: animating ? `transform ${transitionMs}ms ${CAMERA_EASE}` : undefined,
                }}
            >
                <svg className="absolute" style={{ left: -svgHalfW, top: -svgHalfH, pointerEvents: 'none' }} width={svgHalfW * 2} height={svgHalfH * 2}>
                    <defs>
                        <pattern id={floorPatternId} width={TILE_W} height={TILE_H} patternUnits="userSpaceOnUse">
                            <path d={patternPath} fill="none" style={{ stroke: 'rgb(var(--iso-glint) / 0.06)' }} strokeWidth={Math.max(FLOOR_LINE_MIN, FLOOR_LINE_PX / zoom)} />
                        </pattern>
                    </defs>
                    <rect width={svgHalfW * 2} height={svgHalfH * 2} fill={`url(#${floorPatternId})`} />
                </svg>

                {boxDrop && (
                    // The place left stays marked during the gesture.
                    <ContainerBlock container={{ ...boxDrop.source, id: `${boxDrop.source.id}:origin`, label: null, cta: undefined, ghost: true }} worldOffset={worldOffset} selected={false} still />
                )}

                {containers.map(container => {
                    const carried = boxDrop?.source.id === container.id
                    return (
                        <ContainerBlock
                            key={container.id}
                            container={carried ? { ...container, ...boxDrop.rect, color: boxDrop.valid ? container.color : INVALID_DROP_COLOR } : container}
                            worldOffset={worldOffset}
                            selected={container.id === selectedContainerId}
                            highlighted={(placementActive && hoverCell != null && containerContainsTile(container, hoverCell, placeSpan)) || (container.id === dragTargetContainerId && !container.readOnly) || carried}
                            activeHandle={container.id === selectedContainerId ? engagedHandle : null}
                            resizing={resizeState?.containerId === container.id}
                            hovered={container.id === hoverContainerId}
                            still={reducedMotion || paused || !onScreen}
                            onActivate={onContainerSelect ? () => onContainerSelect(container.id) : undefined}
                            glide={carried || container.id === settlingContainerId}
                        />
                    )
                })}

                {resolvedShowLinks && <TileLinks tiles={placedTiles} liveLinks={liveLinks} containers={containers} worldOffset={worldOffset} svgHalfW={svgHalfW} svgHalfH={svgHalfH} reducedMotion={reducedMotion} />}

                {drawStart && drawEnd && <ContainerDrawPreview start={drawStart} end={drawEnd} worldOffset={worldOffset} color={drawColor} />}

                {interactive &&
                    hoverCell &&
                    !dragState &&
                    !boxDrag &&
                    !drawStart &&
                    (() => {
                        const hoverSpan = placementActive ? placeSpan : DEFAULT_SPAN
                        const box = tileBox(hoverCell.col, hoverCell.row, hoverSpan, worldOffset)
                        return (
                            <div
                                className="absolute"
                                style={{
                                    left: box.left,
                                    top: box.top,
                                    width: box.width,
                                    height: box.height,
                                    clipPath: DIAMOND,
                                    backgroundColor: 'rgb(var(--iso-glint) / 0.08)',
                                    pointerEvents: 'none',
                                    zIndex: tileZ(hoverCell.col, hoverCell.row, hoverSpan, 9999),
                                }}
                            />
                        )
                    })()}

                {dragState &&
                    (() => {
                        const box = tileBox(dragState.startPos.col, dragState.startPos.row, dragState.span, worldOffset)
                        return (
                            <div
                                className="absolute"
                                style={{
                                    left: box.left,
                                    top: box.top,
                                    width: box.width,
                                    height: box.height,
                                    clipPath: DIAMOND,
                                    backgroundColor: 'rgb(var(--iso-glint) / 0.08)',
                                    pointerEvents: 'none',
                                    zIndex: tileZ(dragState.startPos.col, dragState.startPos.row, dragState.span, 10000),
                                }}
                            />
                        )
                    })()}

                {dragState &&
                    dragGhostCell &&
                    (() => {
                        const box = tileBox(dragGhostCell.col, dragGhostCell.row, dragState.span, worldOffset)
                        const W = dragState.span * TILE_W
                        const H = dragState.span * TILE_H
                        const occupied = tiles.some(t => t.id !== dragState.tileId && isPlaced(t.position) && tilesOverlap(dragGhostCell, t.position, dragState.span, spanOf(t)))
                        const refused = occupied || !!containers.find(ct => containerContainsTile(ct, dragGhostCell, dragState.span))?.readOnly
                        return (
                            <svg
                                className="absolute pointer-events-none"
                                style={{
                                    left: box.left,
                                    top: box.top,
                                    width: box.width,
                                    height: box.height,
                                    zIndex: tileZ(dragGhostCell.col, dragGhostCell.row, dragState.span, 10000),
                                    transition: 'left 150ms cubic-bezier(0.2, 0, 0, 1), top 150ms cubic-bezier(0.2, 0, 0, 1)',
                                }}
                            >
                                <polygon points={`${W / 2},0 ${W},${H / 2} ${W / 2},${H} 0,${H / 2}`} fill="none" style={{ stroke: refused ? '#ef4444' : 'rgb(var(--iso-glint) / 0.3)' }} strokeWidth="1" strokeDasharray="4 3" />
                            </svg>
                        )
                    })()}

                {selectedTileId &&
                    (() => {
                        const sel = placedTiles.find(t => t.id === selectedTileId)
                        if (!sel) return null
                        const span = spanOf(sel)
                        return <BeamRing box={tileBox(sel.position.col, sel.position.row, span, worldOffset)} zIndex={tileZ(sel.position.col, sel.position.row, span, 10000)} span={span} />
                    })()}

                <BuddyZoomProvider zoom={detailZoom(zoom)}>
                    {placedTiles.map(tile => {
                        const isDragging = dragState?.tileId === tile.id
                        const carried = !!boxDrag && tile.containerId === boxDrag.containerId
                        const dragPosition = isDragging && dragGhostCell ? dragGhostCell : carried ? { col: tile.position.col + boxDrag.delta.col, row: tile.position.row + boxDrag.delta.row } : undefined
                        return <TileBlock key={tile.id} tile={tile} selected={tile.id === selectedTileId} hovered={tile.id === hoveredTile?.id} isDragging={isDragging} dragPosition={dragPosition} worldOffset={worldOffset} onSelect={onTileSelect} reducedMotion={reducedMotion} paused={paused || !onScreen} closesEyesAtRest={closesEyesAtRest} justPlaced={tile.justPlaced} />
                    })}
                </BuddyZoomProvider>

                {/* What the colour of the hovered block says. Rendered as a sibling of the tiles and
                    not inside TileBlock: the block sets its own stacking context, so the pill would
                    go behind the tiles standing in front of it. Always mounted, because it holds its
                    own exit: unmounting it when the pointer leaves would cut it short. */}
                <TileStatusBubble tile={hoveredTile ?? null} worldOffset={worldOffset} reducedMotion={reducedMotion} />
                <TileResultsCard tile={hoveredTile ?? null} selected={!!hoveredTile && hoveredTile.id === selectedTileId} worldOffset={worldOffset} reducedMotion={reducedMotion} />

                {/* Live toasts: what each tile is doing (thinking, then acting). */}
                {toasts.map(toast => {
                    const tile = placedTiles.find(t => t.id === toast.tileId)
                    if (!tile) return null
                    return <TileToastBubble key={toast.id} toast={toast} tile={tile} worldOffset={worldOffset} onExpire={onToastExpire} reducedMotion={reducedMotion} />
                })}

                {holdPoint && (
                    // Counter-scaled: the ring circles a finger, it keeps its screen size at any zoom.
                    <div className="absolute pointer-events-none" style={{ left: holdPoint.x, top: holdPoint.y, zIndex: 99999, transform: `scale(${1 / zoom})` }}>
                        <div className="iso-hold-ring" />
                    </div>
                )}

                {onContainerAdd &&
                    !placementActive &&
                    !dragState &&
                    !boxDrag &&
                    !drawStart &&
                    containers.map(container => {
                        if (container.variant === 'placeholder' || container.variant === 'loading') return null
                        if (container.id !== hoverContainerId && container.id !== selectedContainerId) return null
                        const sides = addSidesByContainer.get(container.id)
                        if (!sides || sides.length === 0) return null
                        return (
                            <ContainerAddHandles
                                key={container.id}
                                container={container}
                                sides={sides}
                                worldOffset={worldOffset}
                                label={containerAddLabel ?? t('isoGrid.addBlock')}
                                activeSide={addSide?.containerId === container.id ? addSide.side : null}
                                onAdd={handleContainerAdd}
                                onSideHover={handleAddSideHover}
                            />
                        )
                    })}

                {addSide &&
                    containerAddPreview &&
                    (() => {
                        const rect = containerAddPreview(addSide.containerId, addSide.side)
                        if (!rect) return null
                        return <ContainerDrawPreview start={{ col: rect.colStart, row: rect.rowStart }} end={{ col: rect.colEnd, row: rect.rowEnd }} worldOffset={worldOffset} color={drawColor} animated />
                    })()}

                {placementActive &&
                    hoverCell &&
                    (() => {
                        const valid = !placementRefusal(hoverCell, placeSpan, placementTargets, tiles, placingTileId)
                        const ghostTile: Tile = { id: '__ghost__', position: hoverCell, span: placeSpan, style: placeStyle }
                        return (
                            <>
                                <TileBlock tile={ghostTile} selected={false} worldOffset={worldOffset} ghost={{ valid }} />
                                <BeamRing box={tileBox(hoverCell.col, hoverCell.row, placeSpan, worldOffset)} zIndex={tileZ(hoverCell.col, hoverCell.row, placeSpan, 10000) + 1} color={valid ? 'var(--iso-outline-hot)' : '#ef4444'} span={placeSpan} />
                            </>
                        )
                    })()}

                {worldOverlay?.(zoom)}
            </div>
        </div>
        {showViewControls && <CanvasViewControls onZoomIn={zoomIn} onZoomOut={zoomOut} onRecenter={recenterView} placement={viewControlsPlacement} className={viewControlsClassName} />}
        </div>
    )
})
