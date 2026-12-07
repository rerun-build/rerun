'use client'

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { CONTAINER_SIDES, DEFAULT_SPAN, DIAMOND, GRID_SIZE, ISO_ZOOM, MIN_CONTAINER_SPAN, TILE_H, TILE_W, clampAnchorToRange, containerCellRange, containerContainsTile, isPlaced, isoPosition, placementRefusal, resizedContainerRect, screenToGrid, tileCoversCell, tileHeadLift, tileTopLift, tileZ, tilesOverlap } from './iso'
import type { Container, ContainerCellRect, ContainerHandle, ContainerSide, FrameInset, IsoCamera, IsoFocusRequest, IsoGridProps, Tile, TileLink, TileToast } from './types'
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
import { useTouchGestures } from './hooks/useTouchGestures'
import { usePrefersReducedMotion } from '../motion'
import { useOnScreen } from './hooks/useOnScreen'
import { CanvasViewControls } from '../CanvasViewControls'
import { useTransientTransition } from '../useTransientTransition'
import { useKitTranslations } from '../locale'

const DEFAULT_MASK = 'radial-gradient(ellipse 70% 70% at 50% 50%, black 60%, transparent 100%)'
const DEFAULT_DRAW_COLOR = '#3b82f6'

// How far (screen px) a press on a draggable tile must travel to become a drag. Below that, the release
// counts as a click and selects the tile. A motionless hold never arms anything.
const DRAG_THRESHOLD_PX = 4

// Constant world offset (depends only on constants): frozen at module level to keep a stable reference
// across renders, otherwise it breaks the memoization of every child on hover.
const CENTER_ISO = isoPosition(GRID_SIZE / 2, GRID_SIZE / 2)
const WORLD_OFFSET = { left: -CENTER_ISO.left, top: -CENTER_ISO.top }

// Same reason as WORLD_OFFSET: a `= []` destructuring default creates a new array on every render and
// breaks the memoization of children for every consumer that omits the prop.
const NO_LINKS: TileLink[] = []
const NO_TOASTS: TileToast[] = []

// The world layer's motion, shared by the framing buttons and the driven camera.
const CAMERA_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
// Default for a `camera` change: much longer than a click on zoom+, since it is a scene move rather
// than an adjustment, and the eye must be able to follow it from one shot to the next.
const DEFAULT_CAMERA_TRANSITION_MS = 620

// Half-extent (world) of the SVG grid background, centered on the origin. Drawn larger than the
// navigable area so it always covers the viewport (the pan itself is bounded to the content, see
// panBounds).
const SVG_HALF_W = Math.ceil(5000 / TILE_W) * TILE_W
const SVG_HALF_H = Math.ceil(3000 / TILE_H) * TILE_H

// Thickness of the floor stroke, in screen pixels: the world layer is scaled by `zoom`, so a thickness
// in world units would render at half a pixel when zooming out and the floor would vanish. 0.9 is
// exactly 0.5 world unit at the default desktop zoom (1.8), the historical look; the floor only ever
// thickens.
const FLOOR_LINE_PX = 0.9
const FLOOR_LINE_MIN = 0.5

// Margins (world) left around the content by the two framings. The recenter button breathes: it is a
// safety net, not a final framing. fitToContent instead hugs the content, since the container was sized
// for it.
const RECENTER_PADDING = TILE_W * 2
const NO_INSET: FrameInset = { left: 0, right: 0 }
const FIT_PADDING = TILE_W / 2

// A keyboard zoom follows the key and repeats while held: it must finish before the next one.
const KEY_ZOOM_TRANSITION_MS = 160
const CONTAINER_FOCUS_MS = 520
const CONTAINER_FOCUS_MAX_ZOOM = 2.4

// Navigation margin (world) around the content: one can pan "around" the spaces without getting lost in
// a huge void. Minimum floor to keep a small playable area even when the grid is empty or holds a
// single space.
const NAV_MARGIN_X = 6 * TILE_W
const NAV_MARGIN_Y = 6 * TILE_H
const MIN_HALF_W = 1500
const MIN_HALF_H = 900

// Positioned bounding box (world) of a tile's diamond (span×span footprint) anchored at (col,row). The
// diamond is centered on the anchor whatever the footprint (that is what TileBlock paints), so the box
// starts half a footprint to its left, not half a cell.
function tileBox(col: number, row: number, span: number, worldOffset: { left: number; top: number }) {
    const p = isoPosition(col, row)
    return { left: p.left - (span * TILE_W - TILE_W) / 2 + worldOffset.left, top: p.top + worldOffset.top, width: span * TILE_W, height: span * TILE_H }
}

// The tile painted under a point of the grid. A block stands above its footprint, so it is hit over
// everything it paints, its raised top included, and the one in front wins: a pointer on the top of
// a buddy would otherwise land on the cells behind it.
function tileUnderPoint(tiles: Tile[], x: number, y: number) {
    let hit: Tile | undefined
    for (const tile of tiles) {
        if (!isPlaced(tile.position)) continue
        const span = spanOf(tile)
        const lift = tileTopLift(tile.style, span)
        const covered = [0, lift / 2, lift].some(rise => {
            const cell = screenToGrid(x, y + rise)
            return tileCoversCell(tile.position.col, tile.position.row, cell.col, cell.row, span)
        })
        if (covered && (!hit || tileZ(tile.position.col, tile.position.row, span) > tileZ(hit.position.col, hit.position.row, spanOf(hit)))) hit = tile
    }
    return hit
}

type WorldBox = { left: number; right: number; top: number; bottom: number }

// Bounding box (world) of the real content: union of the placed tiles' footprints and the containers'
// corners. null if the grid is empty. Used to bound the pan and to frame the recentering.
function contentWorldBox(tiles: Tile[], containers: Container[], worldOffset: { left: number; top: number }): WorldBox | null {
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (const t of tiles) {
        const b = tileBox(t.position.col, t.position.row, spanOf(t), worldOffset)
        left = Math.min(left, b.left)
        right = Math.max(right, b.left + b.width)
        top = Math.min(top, b.top - tileHeadLift(t.style, spanOf(t)))
        bottom = Math.max(bottom, b.top + b.height)
    }
    for (const c of containers) {
        const b = containerWorldBox(c, worldOffset)
        left = Math.min(left, b.left)
        right = Math.max(right, b.right)
        top = Math.min(top, b.top)
        bottom = Math.max(bottom, b.bottom)
    }
    if (!Number.isFinite(left)) return null
    return { left, right, top, bottom }
}

// Bounding box (world) of a container's diamond, without its standing label.
function containerWorldBox(c: Container, worldOffset: { left: number; top: number }): WorldBox {
    const colMin = Math.min(c.col_start, c.col_end)
    const colMax = Math.max(c.col_start, c.col_end)
    const rowMin = Math.min(c.row_start, c.row_end)
    const rowMax = Math.max(c.row_start, c.row_end)
    return {
        left: isoPosition(colMin, rowMax + 1).left + TILE_W / 2 + worldOffset.left,
        right: isoPosition(colMax + 1, rowMin).left + TILE_W / 2 + worldOffset.left,
        top: isoPosition(colMin, rowMin).top + worldOffset.top,
        bottom: isoPosition(colMax + 1, rowMax + 1).top + worldOffset.top,
    }
}

// Framing that fits `box` in `frame`: one rule, shared by the recenter button and fitToContent's
// auto-fit. `pad` is the margin (world) left on each side. `inset`: the bands the host covers, removed
// from the frame; an overlap that would eat almost the whole width is ignored, as nothing would be left
// to frame in.
function fitCamera(box: WorldBox, frame: { width: number; height: number }, maxZoom: number, pad = RECENTER_PADDING, inset: FrameInset = NO_INSET) {
    const covered = inset.left + inset.right < frame.width * 0.75 ? inset : NO_INSET
    const width = frame.width - covered.left - covered.right
    const zoom = Math.min(maxZoom, Math.max(ISO_ZOOM.min, Math.min(width / (box.right - box.left + pad * 2), frame.height / (box.bottom - box.top + pad * 2))))
    return { zoom, pan: { x: -(box.left + box.right) / 2 + (covered.left - covered.right) / 2 / zoom, y: -(box.top + box.bottom) / 2 } }
}

// Is the cell inside container (c), optionally widened by `margin` cells?
function containerContainsCell(c: Container, cell: { col: number; row: number }, margin = 0) {
    const colMin = Math.min(c.col_start, c.col_end) - margin
    const colMax = Math.max(c.col_start, c.col_end) + margin
    const rowMin = Math.min(c.row_start, c.row_end) - margin
    const rowMax = Math.max(c.row_start, c.row_end) + margin
    return cell.col >= colMin && cell.col <= colMax && cell.row >= rowMin && cell.row <= rowMax
}

// The add "+" buttons sit on the floor outside the container: without this margin, going to reach them
// would leave the container and make them vanish under the pointer first.
const ADD_HALO = 2

// Does the cell fall on one of the container's 4 extreme cells, i.e. a resize handle? Names follow the
// diamond's points on screen, not the grid axes.
function handleAtCell(c: Container, cell: { col: number; row: number }): ContainerHandle | null {
    const colStart = Math.min(c.col_start, c.col_end)
    const colEnd = Math.max(c.col_start, c.col_end)
    const rowStart = Math.min(c.row_start, c.row_end)
    const rowEnd = Math.max(c.row_start, c.row_end)

    if (cell.col === colStart && cell.row === rowStart) return 'top'
    if (cell.col === colEnd && cell.row === rowStart) return 'right'
    if (cell.col === colEnd && cell.row === rowEnd) return 'bottom'
    if (cell.col === colStart && cell.row === rowEnd) return 'left'
    return null
}

const spanOf = (t: Tile) => t.span ?? DEFAULT_SPAN

// The canvas's layout box, not its painted box: under a CSS scale the latter is smaller than what the
// grid thinks it has to frame in, and the board ends up zoomed out inside its own container. They
// coincide without a transform.
function layoutBox(container: HTMLElement) {
    return { width: container.offsetWidth, height: container.offsetHeight }
}

type Cell = { col: number; row: number }
type CellRange = ReturnType<typeof containerCellRange>

const INVALID_DROP_COLOR = '#ef4444'
// How long the container and its tiles take to finish sliding after a drop, refused or not.
const SETTLE_MS = 200

const movable = (c: Container) => c.variant !== 'placeholder' && c.variant !== 'loading'
const rangesOverlap = (a: CellRange, b: CellRange) => a.colMin <= b.colMax && b.colMin <= a.colMax && a.rowMin <= b.rowMax && b.rowMin <= a.rowMax
const tileRange = (t: Tile): CellRange => ({ colMin: t.position.col, colMax: t.position.col + spanOf(t) - 1, rowMin: t.position.row, rowMax: t.position.row + spanOf(t) - 1 })

function shiftedRect(c: ContainerCellRect, delta: Cell): ContainerCellRect {
    return { col_start: c.col_start + delta.col, col_end: c.col_end + delta.col, row_start: c.row_start + delta.row, row_end: c.row_end + delta.row }
}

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

    // An interaction is active as soon as a callback is provided. Otherwise the grid is read-only
    // (pan/zoom only).
    const interactive = !!(onTileSelect || onContainerSelect || onTileMove || onConfirmPlacement || onCreateContainerRequest || onContainerAdd || onContainerContextMenu || onTileContextMenu || onResizeContainerLocal || onContainerMove)

    const gestures = scrollGestures && !locked

    const reducedMotion = usePrefersReducedMotion()

    // Placement mode: an existing unplaced tile (placingTileId) OR a new draft (placing).
    const placementActive = !!placingTileId || placing

    // Where placement may land: the container imposed by the host when there is one, otherwise any. An
    // imposed id that cannot be found leaves no target, hence no valid drop, rather than a silent free
    // placement.
    const placementTargets = useMemo(() => containers.filter(c => !c.readOnly && (!placementContainerId || c.id === placementContainerId)), [placementContainerId, containers])

    const placingTileObj = placingTileId ? tiles.find(t => t.id === placingTileId) : undefined
    const placeSpan = placingTileObj ? spanOf(placingTileObj) : placingTile?.span ?? DEFAULT_SPAN
    const placeStyle = placingTileObj?.style ?? placingTile?.style ?? { color: 'var(--iso-tile-muted)' }

    const containerRef = useRef<HTMLDivElement>(null)
    const onScreen = useOnScreen(containerRef)
    // A driven framing wins over a restored one, which wins over the initial values: in all three cases
    // the host knows more than the package default.
    const [zoom, setZoom] = useState(() => camera?.zoom ?? initialCamera?.zoom ?? initialZoomDesktop)
    const zoomRef = useRef(zoom)
    zoomRef.current = zoom
    const [pan, setPan] = useState(() => camera?.pan ?? initialCamera?.pan ?? initialPan)

    // This mount started from a framing set by the host, restored or driven. `restored` stays true (it
    // disables the mobile adjustment and fitToContent), `restorePending` is consumed once the framing
    // could be checked against the real content or the user takes over.
    const restoredRef = useRef(!!initialCamera || !!camera)
    const restorePendingRef = useRef(!!initialCamera || !!camera)
    // The user framed it themselves: fitToContent hands control back for good.
    const userFramedRef = useRef(false)
    // The last framing *requested* through the `camera` prop, not the internal state: it says whether
    // there is anything to play. Comparing to the state would read the clamp's correction as a new
    // order.
    const requestedCameraRef = useRef<IsoCamera | null>(camera)
    // What the camera effect just pushed into the state, so as not to send the host back the order it
    // just gave: it already knows it, and handing it back loops if the host persists it.
    const pushedCameraRef = useRef<IsoCamera | null>(null)
    const { animating, durationMs: transitionMs, animate, cancel: cancelAnim } = useTransientTransition()
    const [hoverCell, setHoverCell] = useState<{ col: number; row: number } | null>(null)
    const [hoverTileId, setHoverTileId] = useState<string | null>(null)
    // Container under the cursor: it carries the add-neighbor "+" buttons (along with the selected
    // container, which is the touch equivalent of hover).
    const [hoverContainerId, setHoverContainerId] = useState<string | null>(null)
    const [addSide, setAddSide] = useState<{ containerId: string; side: ContainerSide } | null>(null)
    // The pointer is on a "+": the root hit-test sees the cell under the button, which may fall just
    // outside the container, and would remove the button from under the finger.
    const overAddHandleRef = useRef(false)
    const [isPanning, setIsPanning] = useState(false)
    const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 })

    const [dragState, setDragState] = useState<{ tileId: string; startPos: { col: number; row: number }; span: number; containerId: string | null } | null>(null)
    const [dragGhostCell, setDragGhostCell] = useState<{ col: number; row: number } | null>(null)

    // Press on a draggable tile, not yet decided between click and drag. Selection waits for the
    // release: selecting on press would open the card of the agent one just wants to move.
    const pendingDragRef = useRef<{ tileId: string; startPos: { col: number; row: number }; span: number; containerId: string | null; origin: { x: number; y: number }; select: boolean; refused?: boolean } | null>(null)

    // Container in hand. `grab` is the cell taken under the pointer, so the container does not jump
    // under the hand.
    const [boxDrag, setBoxDrag] = useState<{ containerId: string; grab: Cell; delta: Cell } | null>(null)
    // Same wait as pendingDragRef: a click on the handle selects, only a gesture moves.
    const pendingBoxDragRef = useRef<{ containerId: string; grab: Cell; origin: { x: number; y: number } } | null>(null)
    const touchGrabRef = useRef<{ containerId: string; grab: Cell } | null>(null)
    const [hoverGripId, setHoverGripId] = useState<string | null>(null)
    const [settlingContainerId, setSettlingContainerId] = useState<string | null>(null)
    const settleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    // Held press on a touch handle, in world-layer coordinates: the ring that fills up.
    const [holdPoint, setHoldPoint] = useState<{ x: number; y: number } | null>(null)

    const handleAddSideHover = useCallback((containerId: string, side: ContainerSide | null) => {
        overAddHandleRef.current = side !== null
        setAddSide(side ? { containerId, side } : null)
    }, [])

    // A face accepts a neighbor only if the host knows where to put it: `containerAddPreview` is both
    // the ghost's rect and the face's green light. Without it, all 4 faces are open. Computed only for
    // containers that carry marks, and outside the render: the array keeps its identity during a pan,
    // so the marks do not re-render every frame.
    const addSidesByContainer = useMemo(() => {
        const map = new Map<string, readonly ContainerSide[]>()
        for (const id of new Set([hoverContainerId, selectedContainerId])) {
            if (!id) continue
            map.set(id, containerAddPreview ? CONTAINER_SIDES.filter(side => containerAddPreview(id, side)) : CONTAINER_SIDES)
        }
        return map
    }, [hoverContainerId, selectedContainerId, containerAddPreview])

    const handleContainerAdd = useCallback(
        (containerId: string, side: ContainerSide) => {
            overAddHandleRef.current = false
            setAddSide(null)
            setHoverContainerId(null)
            onContainerAdd?.(containerId, side)
        },
        [onContainerAdd]
    )

    const [drawStart, setDrawStart] = useState<{ col: number; row: number } | null>(null)
    const [drawEnd, setDrawEnd] = useState<{ col: number; row: number } | null>(null)

    const [resizeState, setResizeState] = useState<{ containerId: string; handle: ContainerHandle } | null>(null)
    const [hoverHandle, setHoverHandle] = useState<ContainerHandle | null>(null)

    // Adjusts the initial mobile zoom without breaking hydration (SSR always renders the desktop value,
    // tightened on mount client-side only). A restored framing wins: otherwise every mobile reload
    // would overwrite the saved zoom while keeping the pan. fitToContent wins too: the container
    // measurement already covers every width, this step would skew it.
    useEffect(() => {
        if (restoredRef.current || fitToContent) return
        if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setZoom(initialZoomMobile)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a one-time adjustment at mount, never redone when the props change
    }, [])

    const anchorFrac = useMemo(
        () => ({
            x: (parseFloat(worldAnchor.left) || 0) / 100,
            y: (parseFloat(worldAnchor.top) || 0) / 100,
        }),
        [worldAnchor.left, worldAnchor.top]
    )

    const anchorFracRef = useRef(anchorFrac)
    anchorFracRef.current = anchorFrac

    const placedTiles = useMemo(() => tiles.filter(t => isPlaced(t.position)), [tiles])

    // Box of the real content (spaces + agents) and the navigable area derived from it = content +
    // margin, with a minimum floor. The pan is bounded to panBounds: one navigates around the content,
    // never in a huge void that would lose the user. Reserved for the interactive board
    // (showViewControls); read-only uses (marketing backgrounds, previews) keep the inherited extent so
    // their initial framing does not move.
    const contentBox = useMemo(() => contentWorldBox(placedTiles, containers, WORLD_OFFSET), [placedTiles, containers])
    const panBounds = useMemo<WorldBox>(() => {
        if (!showViewControls) return { left: -SVG_HALF_W, right: SVG_HALF_W, top: -SVG_HALF_H, bottom: SVG_HALF_H }
        const b = contentBox ?? { left: 0, right: 0, top: 0, bottom: 0 }
        return {
            left: Math.min(b.left - NAV_MARGIN_X, -MIN_HALF_W),
            right: Math.max(b.right + NAV_MARGIN_X, MIN_HALF_W),
            top: Math.min(b.top - NAV_MARGIN_Y, -MIN_HALF_H),
            bottom: Math.max(b.bottom + NAV_MARGIN_Y, MIN_HALF_H),
        }
    }, [showViewControls, contentBox])

    const contentBoxRef = useRef(contentBox)
    contentBoxRef.current = contentBox
    const panBoundsRef = useRef(panBounds)
    panBoundsRef.current = panBounds

    // Bounds the pan to the navigable area (content + margin): no scrolling into the void beyond. If
    // that area is smaller than the viewport (strong zoom out / little content), recenter.
    const clampPan = useCallback((p: { x: number; y: number }, z: number) => {
        const container = containerRef.current
        if (!container) return p
        const rect = container.getBoundingClientRect()
        // Container not measured yet: the bounds invert and clampAxis would silently recenter.
        if (rect.width === 0 || rect.height === 0) return p
        const af = anchorFracRef.current
        const anchorX = rect.width * af.x
        const anchorY = rect.height * af.y
        const b = panBoundsRef.current
        const maxX = -anchorX / z - b.left
        const minX = (rect.width - anchorX) / z - b.right
        const maxY = -anchorY / z - b.top
        const minY = (rect.height - anchorY) / z - b.bottom
        const clampAxis = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)))
        return { x: clampAxis(p.x, minX, maxX), y: clampAxis(p.y, minY, maxY) }
    }, [])

    const getGameCoords = useCallback(
        (clientX: number, clientY: number) => {
            const container = containerRef.current
            if (!container) return null
            const rect = container.getBoundingClientRect()
            const cx = rect.width * anchorFrac.x
            const cy = rect.height * anchorFrac.y

            const mouseX = clientX - rect.left
            const mouseY = clientY - rect.top

            // `clientX` and `rect` are in screen pixels, the grid reasons in local pixels: if an
            // ancestor applies a CSS scale (a shrunken mockup inside a slab), the two are no longer the
            // same unit and the pointer lands beside the tiles. The ratio between the painted box and
            // the layout box gives this factor; it is 1 without a transform.
            const scale = container.offsetWidth > 0 ? rect.width / container.offsetWidth : 1

            const worldX = (mouseX - cx) / (zoom * scale) - pan.x
            const worldY = (mouseY - cy) / (zoom * scale) - pan.y

            const centerIso = isoPosition(GRID_SIZE / 2, GRID_SIZE / 2)
            return { gameX: worldX + centerIso.left, gameY: worldY + centerIso.top }
        },
        [zoom, pan, anchorFrac]
    )

    const getGridCoordsFromClient = useCallback(
        (clientX: number, clientY: number) => {
            const g = getGameCoords(clientX, clientY)
            if (!g) return null
            return screenToGrid(g.gameX - TILE_W / 2, g.gameY)
        },
        [getGameCoords]
    )

    const getTileFromClient = useCallback(
        (clientX: number, clientY: number, candidates: Tile[]) => {
            const g = getGameCoords(clientX, clientY)
            if (!g) return undefined
            return tileUnderPoint(candidates, g.gameX - TILE_W / 2, g.gameY)
        },
        [getGameCoords]
    )

    // Raw "world layer" coordinates under the cursor: the left/top values a child of the transformed
    // layer would need to line up under the pointer (gameCoords - iso center).
    const getWorldCoords = useCallback(
        (clientX: number, clientY: number) => {
            const g = getGameCoords(clientX, clientY)
            if (!g) return null
            return { x: g.gameX - CENTER_ISO.left, y: g.gameY - CENTER_ISO.top }
        },
        [getGameCoords]
    )

    // Anchor of a span×span footprint centered on the cursor (hover, drag, placement). The (span-1)/2
    // tile offset centers the block under the cursor; span=2 gives -TILE_H/2 (historical behavior),
    // span=1 no offset.
    const getTileAnchorFromClient = useCallback(
        (clientX: number, clientY: number, span = DEFAULT_SPAN) => {
            const g = getGameCoords(clientX, clientY)
            if (!g) return null
            return screenToGrid(g.gameX - TILE_W / 2, g.gameY - ((span - 1) * TILE_H) / 2)
        },
        [getGameCoords]
    )

    const getGridCoords = useCallback((e: React.MouseEvent | MouseEvent) => getGridCoordsFromClient(e.clientX, e.clientY), [getGridCoordsFromClient])

    const dropFor = useCallback(
        (containerId: string, delta: Cell) => {
            const source = containers.find(c => c.id === containerId)
            if (!source) return null
            const rect = shiftedRect(source, delta)
            const range = containerCellRange(rect)
            const clear = !containers.some(c => c.id !== containerId && movable(c) && rangesOverlap(range, containerCellRange(c))) && !tiles.some(t => t.containerId !== containerId && isPlaced(t.position) && rangesOverlap(range, tileRange(t)))
            return { source, rect, valid: clear, moved: delta.col !== 0 || delta.row !== 0 }
        },
        [containers, tiles]
    )
    const boxDrop = useMemo(() => (boxDrag ? dropFor(boxDrag.containerId, boxDrag.delta) : null), [boxDrag, dropFor])
    const boxDragRef = useRef(boxDrag)
    boxDragRef.current = boxDrag
    const boxDropRef = useRef(boxDrop)
    boxDropRef.current = boxDrop

    const settle = (containerId: string) => {
        setSettlingContainerId(containerId)
        clearTimeout(settleTimerRef.current)
        settleTimerRef.current = setTimeout(() => setSettlingContainerId(null), SETTLE_MS)
    }
    useEffect(() => () => clearTimeout(settleTimerRef.current), [])

    // End of a hand move. Refused or cancelled, the container slides back.
    const finishBoxDrag = (commit: boolean) => {
        const drop = boxDropRef.current
        setBoxDrag(null)
        if (!drop) return
        settle(drop.source.id)
        if (commit && drop.valid && drop.moved) onContainerMove?.(drop.source.id, drop.rect)
    }
    const finishBoxDragRef = useRef(finishBoxDrag)
    finishBoxDragRef.current = finishBoxDrag

    // The container whose floor is under this point. A tile placed on it still takes the hit.
    const containerGripAt = (clientX: number, clientY: number, cell: Cell | null) => {
        if (!onContainerMove || locked || mode === 'draw' || !cell) return null
        const c = containers.find(c => movable(c) && containerContainsCell(c, cell))
        if (!c || c.readOnly) return null
        return getTileFromClient(clientX, clientY, tiles) ? null : c.id
    }
    const containerGripAtRef = useRef(containerGripAt)
    containerGripAtRef.current = containerGripAt

    // Resolves a placement from a screen point, whatever the input device. Mouse and touch thus share
    // exactly the same centering, clamp and collision check.
    const resolvePlacementAtClientPoint = useCallback(
        (clientX: number, clientY: number) => {
            const rawAnchor = getTileAnchorFromClient(clientX, clientY, placeSpan)
            if (!rawAnchor) return null

            const c = clampPlacementToContainer ? placementTargets[0] : undefined
            const anchor = c ? clampAnchorToRange(containerCellRange(c), placeSpan, rawAnchor) : rawAnchor
            return { anchor, refusal: placementRefusal(anchor, placeSpan, placementTargets, tiles, placingTileId, containers) }
        },
        [getTileAnchorFromClient, placeSpan, clampPlacementToContainer, placementTargets, tiles, placingTileId, containers]
    )

    // Bounds the anchor so the whole span×span footprint fits in the targeted container. That is no
    // longer the one the tile comes from: while the reference was the starting container, the ghost
    // stayed trapped in it and a move to another could not even be expressed.
    const clampAnchorToContainer = (containerId: string | null, span: number, anchor: { col: number; row: number }) => {
        const c = containerId ? containers.find(ct => ct.id === containerId) : null
        if (!c) return anchor
        return clampAnchorToRange(containerCellRange(c), span, anchor)
    }

    // The arrival container announces itself during the drag, and only when it is not the one the tile
    // comes from: an internal reposition has nothing to report.
    const dragOriginContainerId = dragState ? tiles.find(t => t.id === dragState.tileId)?.containerId ?? null : null
    const dragTargetContainerId = dragState && dragState.containerId !== dragOriginContainerId ? dragState.containerId : null

    // As soon as the user frames the view themselves, the restore phase is over: otherwise a board that
    // stayed empty (contentBox null forever) would keep the reactive clamp disabled indefinitely.
    const beginGesture = useCallback(() => {
        restorePendingRef.current = false
        userFramedRef.current = true
        // The user takes over: nothing left to filter, everything that follows is theirs.
        pushedCameraRef.current = null
        cancelAnim()
    }, [cancelAnim])
    const beginFraming = useCallback(
        (transitionMs?: number) => {
            restorePendingRef.current = false
            userFramedRef.current = true
            animate(transitionMs)
        },
        [animate]
    )

    useEffect(() => {
        const container = containerRef.current
        if (!container || !gestures) return
        const handleWheel = (e: WheelEvent) => {
            e.preventDefault()
            beginGesture()
            if (e.ctrlKey || e.metaKey) {
                setZoom(z => Math.min(ISO_ZOOM.max, Math.max(ISO_ZOOM.min, z - e.deltaY * 0.001)))
            } else {
                // Two-finger swipe: smooth 2D pan (macOS inertia for free)
                const z = zoomRef.current
                setPan(p => clampPan({ x: p.x - e.deltaX / z, y: p.y - e.deltaY / z }, z))
            }
        }
        container.addEventListener('wheel', handleWheel, { passive: false })
        return () => container.removeEventListener('wheel', handleWheel)
    }, [gestures, clampPan, beginGesture])

    // Zooming out enlarges the world viewport, and the content can move (space created/moved/deleted):
    // re-bounds the pan so no empty edge shows and no content becomes unreachable. While a restored
    // framing has not seen real content, panBounds is the MIN_HALF_* floor and would pull a
    // legitimately distant pan back to the origin: wait for contentBox.
    useEffect(() => {
        if (restorePendingRef.current) {
            if (!contentBox) return
            restorePendingRef.current = false
        }
        setPan(p => clampPan(p, zoom))
    }, [zoom, clampPan, panBounds, contentBox])

    const onCameraChangeRef = useRef(onCameraChange)
    onCameraChangeRef.current = onCameraChange

    // Driven camera: re-read on every change of **value**. The dependencies are scalar on purpose: a
    // host that recomputes its framing mid-render passes a new object each time, and `setPan` with a
    // new object is never Object.is-equal, so the loop would be infinite.
    useEffect(() => {
        if (!camera) return
        // True even when the prop arrives after mount: the host owns the framing, so the mobile step
        // and fitToContent step aside for good.
        restoredRef.current = true

        const previous = requestedCameraRef.current
        requestedCameraRef.current = camera
        if (previous && previous.zoom === camera.zoom && previous.pan.x === camera.pan.x && previous.pan.y === camera.pan.y) return

        // The zoom is not bounded to the gesture's ISO_ZOOM: those are manipulation limits, not a scene
        // constraint, and a host asking for more knows what it frames.
        const nextPan = clampPan(camera.pan, camera.zoom)
        // A first framing is placed, not played: sliding from an arbitrary default would show a shot
        // the scene never had.
        if (previous) animate(cameraTransitionMs)
        pushedCameraRef.current = { pan: nextPan, zoom: camera.zoom }
        setZoom(camera.zoom)
        setPan(nextPan)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [camera?.zoom, camera?.pan.x, camera?.pan.y, cameraTransitionMs, clampPan, animate])

    // Compared by value and never consumed: clampPan always returns a new object, so a zoom change
    // makes a `pan` of identical value pass through here again, which a single-use filter would leak to
    // the host.
    useEffect(() => {
        const pushed = pushedCameraRef.current
        if (pushed && pushed.zoom === zoom && pushed.pan.x === pan.x && pushed.pan.y === pan.y) return
        onCameraChangeRef.current?.({ pan, zoom })
    }, [pan, zoom])

    // Read through a ref: the host's overlap changes without the recentering, an order, having to
    // replay.
    const frameInsetRef = useRef(frameInset)
    frameInsetRef.current = frameInset

    // Recenters the view on the content (fit-to-content): safety net when the user got lost.
    const recenterView = useCallback(() => {
        const container = containerRef.current
        if (!container) return
        beginFraming()
        const rect = layoutBox(container)
        const box = contentBoxRef.current
        if (!box) {
            setZoom(initialZoomDesktop)
            setPan(clampPan({ x: 0, y: 0 }, initialZoomDesktop))
            return
        }
        const camera = fitCamera(box, rect, ISO_ZOOM.max, RECENTER_PADDING, frameInsetRef.current)
        setZoom(camera.zoom)
        setPan(clampPan(camera.pan, camera.zoom))
    }, [clampPan, initialZoomDesktop, beginFraming])

    // The mount value is the reference: what triggers is the change. Compared with the last processed
    // value and not just the dependencies, because recenterView changes identity and would replay the
    // framing without the host asking for anything.
    const recenterSignalRef = useRef(recenterSignal)
    useEffect(() => {
        if (recenterSignal === recenterSignalRef.current) return
        recenterSignalRef.current = recenterSignal
        recenterView()
    }, [recenterSignal, recenterView])

    const tilesRef = useRef(tiles)
    tilesRef.current = tiles

    const focusTile = useCallback(
        (request: IsoFocusRequest) => {
            const container = containerRef.current
            const tile = tilesRef.current.find(t => t.id === request.tileId)
            if (!container || !tile || !isPlaced(tile.position)) return
            beginFraming()
            const rect = layoutBox(container)
            const box = tileBox(tile.position.col, tile.position.row, spanOf(tile), WORLD_OFFSET)
            const nextZoom = Math.max(zoomRef.current, initialZoomDesktop)
            // An overlap that would eat almost the whole canvas leaves nothing to center in: fall back
            // to the middle of the container.
            const insetRight = request.insetRight && request.insetRight < rect.width * 0.75 ? request.insetRight : 0
            const pan = { x: -(box.left + box.width / 2) - insetRight / 2 / nextZoom, y: -(box.top + box.height / 2) }
            setZoom(nextZoom)
            setPan(clampPan(pan, nextZoom))
        },
        [beginFraming, clampPan, initialZoomDesktop]
    )

    const focusNonceRef = useRef(focusRequest?.nonce)
    useEffect(() => {
        if (!focusRequest || focusRequest.nonce === focusNonceRef.current) return
        focusNonceRef.current = focusRequest.nonce
        focusTile(focusRequest)
    }, [focusRequest, focusTile])

    const { left: insetLeft, right: insetRight } = frameInset
    // The first framing is placed, later ones slide: only at mount does a scene arrive from nowhere.
    // Afterwards, a reframe always answers something the user just saw move (a panel opening and taking
    // its band, a window being resized), and skipping zoom and center while the cause slides reads as a
    // glitch. `animate()` only arms the CSS transition, without setting `userFramed`: auto-framing
    // keeps working, unlike `beginFraming`.
    const fittedRef = useRef(false)
    // Framing measured on the container (fitToContent), at mount then on every resize. It depends only
    // on the container size: the content box is read through a ref, so a tile change, which tells a
    // step, never moves the camera.
    useEffect(() => {
        const container = containerRef.current
        if (!fitToContent || !container || restoredRef.current) return
        const applyFit = () => {
            if (userFramedRef.current) return
            const box = contentBoxRef.current
            const rect = layoutBox(container)
            if (!box || rect.width === 0 || rect.height === 0) return
            const camera = fitCamera(box, rect, initialZoomDesktop, FIT_PADDING, { left: insetLeft, right: insetRight })
            if (fittedRef.current) animate()
            fittedRef.current = true
            setZoom(camera.zoom)
            setPan(clampPan(camera.pan, camera.zoom))
        }
        const observer = new ResizeObserver(applyFit)
        observer.observe(container)
        return () => observer.disconnect()
    }, [fitToContent, initialZoomDesktop, clampPan, insetLeft, insetRight, animate])

    const stepZoom = useCallback(
        (direction: 'in' | 'out', transitionMs?: number) => {
            beginFraming(transitionMs)
            setZoom(z => (direction === 'in' ? Math.min(ISO_ZOOM.max, z * ISO_ZOOM.step) : Math.max(ISO_ZOOM.min, z / ISO_ZOOM.step)))
        },
        [beginFraming]
    )
    const zoomIn = useCallback(() => stepZoom('in'), [stepZoom])
    const zoomOut = useCallback(() => stepZoom('out'), [stepZoom])

    const containersRef = useRef(containers)
    containersRef.current = containers

    const focusContainer = useCallback(
        (containerId: string, insetRight = 0) => {
            const container = containerRef.current
            const target = containersRef.current.find(c => c.id === containerId)
            if (!container || !target) return
            beginFraming(CONTAINER_FOCUS_MS)
            const diamond = containerWorldBox(target, WORLD_OFFSET)
            // The label stands on the diamond's top-left edge: keep its height.
            const box = { ...diamond, top: diamond.top - TILE_W }
            const inset = { left: frameInsetRef.current.left, right: Math.max(frameInsetRef.current.right, insetRight) }
            const camera = fitCamera(box, layoutBox(container), CONTAINER_FOCUS_MAX_ZOOM, TILE_W, inset)
            setZoom(camera.zoom)
            setPan(clampPan(camera.pan, camera.zoom))
        },
        [beginFraming, clampPan]
    )

    const viewNonceRef = useRef(viewRequest?.nonce)
    useEffect(() => {
        if (!viewRequest || viewRequest.nonce === viewNonceRef.current) return
        viewNonceRef.current = viewRequest.nonce
        if (viewRequest.kind === 'fitContainer') focusContainer(viewRequest.containerId, viewRequest.insetRight)
        else stepZoom(viewRequest.kind === 'zoomIn' ? 'in' : 'out', KEY_ZOOM_TRANSITION_MS)
    }, [viewRequest, focusContainer, stepZoom])

    const startPan = useCallback((e: React.PointerEvent) => {
        if (locked) return
        beginGesture()
        setIsPanning(true)
        panStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
    }, [pan, beginGesture, locked])

    const handlePointerDown = (e: React.PointerEvent) => {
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

        if (e.button === 1 || e.altKey) {
            startPan(e)
            return
        }

        // The real `contextmenu` event opens the Radix menu in the host. Here we only keep a right
        // click on a menu-able target from starting a pan before the menu opens.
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
            setDrawStart(cell)
            setDrawEnd(cell)
            return
        }

        if (selectedContainerId && onResizeContainerLocal) {
            const c = containers.find(c => c.id === selectedContainerId)
            const handle = c && !c.readOnly ? handleAtCell(c, cell) : null
            if (c && handle) {
                // Without capture, an enlargement that passes under the side panel loses its
                // pointermove and pointerup: the container is never committed.
                e.currentTarget.setPointerCapture(e.pointerId)
                setResizeState({ containerId: c.id, handle })
                onResizingContainerChange?.(c.id)
                return
            }
        }

        const gripped = containerGripAt(e.clientX, e.clientY, cell)
        if (gripped) {
            e.currentTarget.setPointerCapture(e.pointerId)
            pendingBoxDragRef.current = { containerId: gripped, grab: cell, origin: { x: e.clientX, y: e.clientY } }
            return
        }

        const clickedTile = onTileSelect || onTileMove ? getTileFromClient(e.clientX, e.clientY, tiles) : undefined
        if (clickedTile) {
            const canSelect = clickedTile.selectable ?? !!onTileSelect
            const canDrag = (clickedTile.draggable ?? !!onTileMove) && !!onTileMove
            // A tile held in place still waits for the threshold: a click selects it, only a pull
            // is refused.
            const refusable = !canDrag && clickedTile.draggable === false && !!onTileMove && !!onTileMoveRefused
            if (canDrag || refusable) {
                // Capture guarantees a release outside the board still ends in handlePointerUp.
                e.currentTarget.setPointerCapture(e.pointerId)
                pendingDragRef.current = {
                    tileId: clickedTile.id,
                    startPos: clickedTile.position,
                    span: spanOf(clickedTile),
                    containerId: clickedTile.containerId ?? null,
                    origin: { x: e.clientX, y: e.clientY },
                    select: canSelect,
                    refused: refusable,
                }
                return
            }
            if (canSelect) {
                onTileSelect?.(clickedTile.id)
                onContainerSelect?.(null)
                return
            }
        }

        const clickedContainer = onContainerSelect ? containers.find(c => containerContainsCell(c, cell)) : undefined
        if (clickedContainer) {
            onContainerSelect?.(clickedContainer.id)
            onTileSelect?.(null)
            return
        }

        onTileSelect?.(null)
        onContainerSelect?.(null)
        startPan(e)
    }

    const handlePointerMove = (e: React.PointerEvent) => {
        if (e.pointerType === 'touch') return

        // Press not yet promoted to a drag: no hover nor pan until the threshold is crossed.
        const pending = pendingDragRef.current
        if (pending) {
            if (Math.hypot(e.clientX - pending.origin.x, e.clientY - pending.origin.y) < DRAG_THRESHOLD_PX) return
            pendingDragRef.current = null
            const { tileId, startPos, span, containerId } = pending
            if (pending.refused) {
                onTileMoveRefused?.(tileId)
                return
            }
            const anchor = getTileAnchorFromClient(e.clientX, e.clientY, span)
            setDragState({ tileId, startPos, span, containerId })
            setDragGhostCell(anchor ? clampAnchorToContainer(containerId, span, anchor) : startPos)
            return
        }

        const pendingBox = pendingBoxDragRef.current
        if (pendingBox) {
            if (Math.hypot(e.clientX - pendingBox.origin.x, e.clientY - pendingBox.origin.y) < DRAG_THRESHOLD_PX) return
            pendingBoxDragRef.current = null
            setHoverCell(null)
            setHoverHandle(null)
            setHoverContainerId(null)
            setBoxDrag({ containerId: pendingBox.containerId, grab: pendingBox.grab, delta: { col: 0, row: 0 } })
            return
        }

        onPointerWorldMove?.(getWorldCoords(e.clientX, e.clientY))

        if (boxDrag) {
            const at = getGridCoords(e)
            if (!at) return
            const delta = { col: at.col - boxDrag.grab.col, row: at.row - boxDrag.grab.row }
            if (delta.col !== boxDrag.delta.col || delta.row !== boxDrag.delta.row) setBoxDrag({ ...boxDrag, delta })
            return
        }

        const cell = getGridCoords(e)
        setHoverGripId(containerGripAt(e.clientX, e.clientY, cell))
        const hoverSpan = placementActive ? placeSpan : DEFAULT_SPAN
        const anchor = getTileAnchorFromClient(e.clientX, e.clientY, hoverSpan)
        // The cell highlight is painted above the Boxes: under a pill's cursor it would go through it.
        const overPill = !placementActive && e.target instanceof Element && !!e.target.closest('.iso-placeholder-label')
        if (overPill) {
            setHoverCell(null)
        } else if (anchor && interactive) {
            const c = placementActive && clampPlacementToContainer ? placementTargets[0] : undefined
            setHoverCell(c ? clampAnchorToRange(containerCellRange(c), hoverSpan, anchor) : anchor)
            setHoverTileId(getTileFromClient(e.clientX, e.clientY, tiles)?.id ?? null)
        }

        const resizable = interactive && !isPanning && !dragState && !drawStart && !placementActive && selectedContainerId && onResizeContainerLocal
        const selectedContainer = resizable ? containers.find(c => c.id === selectedContainerId) : undefined
        setHoverHandle(selectedContainer && !selectedContainer.readOnly && cell ? handleAtCell(selectedContainer, cell) : null)

        if ((onContainerAdd || onContainerMove) && !overAddHandleRef.current) {
            const idle = interactive && !isPanning && !dragState && !drawStart && !placementActive && mode !== 'draw'
            const exact = idle && cell ? containers.find(c => containerContainsCell(c, cell)) : undefined
            const halo = !exact && idle && cell ? containers.find(c => c.id === hoverContainerId && containerContainsCell(c, cell, ADD_HALO)) : undefined
            setHoverContainerId(exact?.id ?? halo?.id ?? null)
        }

        if (isPanning) {
            const dx = (e.clientX - panStart.current.x) / zoom
            const dy = (e.clientY - panStart.current.y) / zoom
            setPan(clampPan({ x: panStart.current.panX + dx, y: panStart.current.panY + dy }, zoom))
            return
        }

        if (dragState) {
            const dragAnchor = getTileAnchorFromClient(e.clientX, e.clientY, dragState.span)
            if (!dragAnchor) return
            // The cell under the pointer designates a container, as everywhere else here, not the
            // footprint, which straddles two containers near an edge. Failing that, keep the last
            // hovered one: passing through the void between two Boxes would otherwise send the ghost to
            // stick to the one it came from, for one cell.
            const hovered = dragState.containerId && cell ? containers.find(c => containerContainsCell(c, cell)) : undefined
            const containerId = hovered?.id ?? dragState.containerId
            if (containerId !== dragState.containerId) setDragState({ ...dragState, containerId })
            setDragGhostCell(clampAnchorToContainer(containerId, dragState.span, dragAnchor))
            return
        }

        if (drawStart && cell) {
            setDrawEnd(cell)
        }

        if (resizeState && cell && onResizeContainerLocal) {
            const c = containers.find(ct => ct.id === resizeState.containerId)
            if (c) {
                const inside = tiles.filter(t => t.containerId === resizeState.containerId && isPlaced(t.position)).map(t => ({ col: t.position.col, row: t.position.row, span: spanOf(t) }))
                onResizeContainerLocal(resizeState.containerId, resizedContainerRect(c, resizeState.handle, cell, inside))
            }
        }
    }

    const handlePointerUp = (e: React.PointerEvent) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
        setIsPanning(false)

        // Released without crossing the threshold: it was a click. A pointercancel selects nothing.
        const pending = pendingDragRef.current
        if (pending) {
            pendingDragRef.current = null
            if (pending.select && e.type !== 'pointercancel') {
                onTileSelect?.(pending.tileId)
                onContainerSelect?.(null)
            }
            return
        }

        const pendingBox = pendingBoxDragRef.current
        if (pendingBox) {
            pendingBoxDragRef.current = null
            if (e.type !== 'pointercancel') {
                onContainerSelect?.(pendingBox.containerId)
                onTileSelect?.(null)
            }
            return
        }

        if (boxDrag) {
            finishBoxDrag(e.type !== 'pointercancel')
            return
        }

        if (resizeState) {
            onResizeContainerCommit?.(resizeState.containerId)
            onResizingContainerChange?.(null)
            setResizeState(null)
            return
        }

        if (drawStart && drawEnd && canDraw && onCreateContainerRequest) {
            const colStart = Math.min(drawStart.col, drawEnd.col)
            const colEnd = Math.max(drawStart.col, drawEnd.col)
            const rowStart = Math.min(drawStart.row, drawEnd.row)
            const rowEnd = Math.max(drawStart.row, drawEnd.row)

            // A container must respect the same floor as resize
            if (colEnd - colStart >= MIN_CONTAINER_SPAN - 1 && rowEnd - rowStart >= MIN_CONTAINER_SPAN - 1) {
                onCreateContainerRequest({ colStart, rowStart, colEnd, rowEnd })
            }

            setDrawStart(null)
            setDrawEnd(null)
            return
        }

        if (dragState && dragGhostCell) {
            const didMove = dragGhostCell.col !== dragState.startPos.col || dragGhostCell.row !== dragState.startPos.row
            if (didMove && onTileMove) {
                const tile = tiles.find(t => t.id === dragState.tileId)
                // A tile can be dropped in any container, not only the one it came from: the host
                // is told which one it landed in and decides what that means.
                const target = tile?.containerId ? containers.find(ct => containerContainsTile(ct, dragGhostCell, dragState.span)) : undefined
                const landed = tile?.containerId ? !!target : true
                const occupied = tiles.some(t => t.id !== dragState.tileId && isPlaced(t.position) && tilesOverlap(dragGhostCell, t.position, dragState.span, spanOf(t)))
                if (!occupied && landed && target?.readOnly) onTileMoveRefused?.(dragState.tileId)
                else if (!occupied && landed) onTileMove(dragState.tileId, dragGhostCell, target?.id)
            }
            setDragState(null)
            setDragGhostCell(null)
        }
    }

    const touchTilesRef = useRef(tiles)
    touchTilesRef.current = tiles
    const touchContainersRef = useRef(containers)
    touchContainersRef.current = containers

    const touchCallbacks = useMemo(
        () => ({
            onPan(dx: number, dy: number) {
                beginGesture()
                const z = zoomRef.current
                setPan(p => clampPan({ x: p.x + dx / z, y: p.y + dy / z }, z))
            },
            onZoom(scaleFactor: number, _centerX: number, _centerY: number) {
                beginGesture()
                setZoom(z => Math.min(ISO_ZOOM.max, Math.max(ISO_ZOOM.min, z * scaleFactor)))
            },
            onTap(clientX: number, clientY: number) {
                // In placement, the tap replaces the mouse hover/click. An invalid tap keeps the draft
                // active and leaves its red ghost visible to show where to retry.
                if (placementActive && onConfirmPlacement) {
                    const placement = resolvePlacementAtClientPoint(clientX, clientY)
                    if (!placement) return
                    setHoverCell(placement.anchor)
                    if (placement.refusal) onPlacementRefused?.(placement.refusal)
                    else onConfirmPlacement(placement.anchor)
                    return
                }

                if (!onTileSelect && !onContainerSelect) return
                const cell = getGridCoordsFromClient(clientX, clientY)
                if (!cell) return

                const tappedTile = onTileSelect ? getTileFromClient(clientX, clientY, touchTilesRef.current) : undefined
                if (tappedTile && (tappedTile.selectable ?? true)) {
                    onTileSelect?.(tappedTile.id)
                    onContainerSelect?.(null)
                    return
                }

                const tappedContainer = onContainerSelect ? touchContainersRef.current.find(c => containerContainsCell(c, cell)) : undefined
                if (tappedContainer) {
                    onContainerSelect?.(tappedContainer.id)
                    onTileSelect?.(null)
                } else {
                    onTileSelect?.(null)
                    onContainerSelect?.(null)
                }
            },
            // On touch, the floor is taken by a held press, so as not to steal the pan.
            grabAt(clientX: number, clientY: number) {
                if (placementActive || boxDragRef.current) return false
                const cell = getGridCoordsFromClient(clientX, clientY)
                const containerId = containerGripAtRef.current(clientX, clientY, cell)
                if (!containerId || !cell) return false
                touchGrabRef.current = { containerId, grab: cell }
                return true
            },
            onGrabHold(clientX: number, clientY: number) {
                setHoldPoint(getWorldCoords(clientX, clientY))
            },
            onGrabStart() {
                setHoldPoint(null)
                const grabbed = touchGrabRef.current
                if (grabbed) setBoxDrag({ ...grabbed, delta: { col: 0, row: 0 } })
            },
            onGrabMove(clientX: number, clientY: number) {
                const held = boxDragRef.current
                const cell = getGridCoordsFromClient(clientX, clientY)
                if (held && cell) setBoxDrag({ ...held, delta: { col: cell.col - held.grab.col, row: cell.row - held.grab.row } })
            },
            onGrabEnd(committed: boolean) {
                setHoldPoint(null)
                touchGrabRef.current = null
                if (boxDragRef.current) finishBoxDragRef.current(committed)
            },
        }),
        [placementActive, onConfirmPlacement, onPlacementRefused, resolvePlacementAtClientPoint, getGridCoordsFromClient, getTileFromClient, getWorldCoords, onTileSelect, onContainerSelect, clampPan, beginGesture]
    )

    useTouchGestures(containerRef, touchCallbacks, gestures)

    // Escape puts the container back in place.
    const draggingBox = !!boxDrag
    useEffect(() => {
        if (!draggingBox) return
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') finishBoxDragRef.current(false)
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [draggingBox])

    const handleContextMenu = (e: React.MouseEvent) => {
        const cell = getGridCoords(e)
        if (!cell) {
            e.preventDefault()
            return
        }

        // Do not preventDefault on a valid target: the event must bubble up to the Radix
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

        // The background has no application menu and must not show the browser's.
        e.preventDefault()
    }

    const worldOffset = WORLD_OFFSET

    const patternPath = `M ${TILE_W / 2} 0 L ${TILE_W} ${TILE_H / 2} L ${TILE_W / 2} ${TILE_H} L 0 ${TILE_H / 2} Z`

    // One id per grid: `url(#…)` resolves to the first element of the document carrying that id, so a
    // board opened over another would inherit the stroke width computed for the first one's zoom.
    const floorPatternId = `isoTile-${useId()}`
    const svgHalfW = SVG_HALF_W
    const svgHalfH = SVG_HALF_H

    const resolvedShowLinks = showLinks ?? liveLinks.length > 0

    // Handle under the cursor: the one being dragged, otherwise the one hovered.
    const engagedHandle = resizeState?.handle ?? hoverHandle

    // Tile under the cursor. Computed here rather than in each block's render: its status bubble
    // renders outside it, and so has no access to a TileBlock's local hover.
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
          ? // On screen, the top/bottom points of the diamond move vertically, left/right horizontally.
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

    // Narration of "live" toasts for screen readers (the canvas is purely visual).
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
                // scrollGestures off: let the page's native scroll pass over the grid
                touchAction: gestures ? 'none' : 'auto',
                ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : {}),
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
                onPointerWorldMove?.(null)
                setHoverHandle(null)
                setHoverCell(null)
                setHoverContainerId(null)
                setHoverGripId(null)
                // Safety net: if a "+" vanished under the pointer (container deleted), leaving the
                // canvas resets the flag instead of freezing the hover for good.
                overAddHandleRef.current = false
                setAddSide(null)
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
                    // The vacated spot stays marked during the gesture.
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

                {/* What the hovered block's color says. Rendered as a sibling of the tiles and not inside
                    TileBlock: the block creates its own stacking context, so the pill would go behind the
                    tiles standing in front of it. Always mounted, since it holds its own exit: unmounting
                    it when the cursor leaves would cut it short. */}
                <TileStatusBubble tile={hoveredTile ?? null} worldOffset={worldOffset} reducedMotion={reducedMotion} />
                <TileResultsCard tile={hoveredTile ?? null} selected={!!hoveredTile && hoveredTile.id === selectedTileId} worldOffset={worldOffset} reducedMotion={reducedMotion} />

                {/* Live toasts: show what each tile is doing (reasoning → action). */}
                {toasts.map(toast => {
                    const tile = placedTiles.find(t => t.id === toast.tileId)
                    if (!tile) return null
                    return <TileToastBubble key={toast.id} toast={toast} tile={tile} worldOffset={worldOffset} onExpire={onToastExpire} reducedMotion={reducedMotion} />
                })}

                {holdPoint && (
                    // Counter-scale: the ring surrounds a finger, so it keeps its screen size at any
                    // zoom.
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
