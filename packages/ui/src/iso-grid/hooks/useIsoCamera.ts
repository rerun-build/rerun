'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { ISO_ZOOM, TILE_W, isPlaced } from '../iso'
import { WORLD_OFFSET, containerWorldBox, contentWorldBox, layoutBox, spanOf, tileBox } from '../board-geometry'
import { FIT_PADDING, RECENTER_PADDING, anchorFraction, clampPanToBounds, fitCamera, panBoundsFor } from '../camera'
import { useTransientTransition } from '../../useTransientTransition'
import type { Container, FrameInset, IsoCamera, IsoFocusRequest, IsoViewRequest, Tile } from '../types'

// A keyboard zoom follows the key, which repeats when held: it must end before the next one.
const KEY_ZOOM_TRANSITION_MS = 160
const CONTAINER_FOCUS_MS = 520
const CONTAINER_FOCUS_MAX_ZOOM = 2.4

type Point = { x: number; y: number }

type IsoCameraOptions = {
    containerRef: RefObject<HTMLDivElement | null>
    tiles: Tile[]
    placedTiles: Tile[]
    containers: Container[]
    worldAnchor: { left: string; top: string }
    initialPan: Point
    initialZoomDesktop: number
    initialZoomMobile: number
    initialCamera: IsoCamera | null
    camera: IsoCamera | null
    cameraTransitionMs: number
    fitToContent: boolean
    recenterSignal: number | undefined
    frameInset: FrameInset
    focusRequest: IsoFocusRequest | null
    viewRequest: IsoViewRequest | null
    showViewControls: boolean
    gestures: boolean
    locked: boolean
    onCameraChange: ((camera: IsoCamera) => void) | undefined
}

// The zoom and pan of the board, and everything that moves them: the user's gestures (wheel,
// pointer pan, touch pan and pinch, zoom buttons), the host's orders (driven camera, restored
// framing, recenter, focus, view requests) and the automatic fit to the container.
export function useIsoCamera({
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
}: IsoCameraOptions) {
    // A driven framing wins over a restored one, which wins over the initial values: in all three
    // cases the host knows more than the package's default.
    const [zoom, setZoom] = useState(() => camera?.zoom ?? initialCamera?.zoom ?? initialZoomDesktop)
    const zoomRef = useRef(zoom)
    zoomRef.current = zoom
    const [pan, setPan] = useState(() => camera?.pan ?? initialCamera?.pan ?? initialPan)

    // This mount started from a framing set by the host, restored or driven. `restored` stays true
    // (it turns off the mobile adjustment and fitToContent); `restorePending` is consumed as soon as
    // the framing could be checked against the real content, or the user takes over.
    const restoredRef = useRef(!!initialCamera || !!camera)
    const restorePendingRef = useRef(!!initialCamera || !!camera)
    // The user framed the board themselves: fitToContent leaves it to them for good.
    const userFramedRef = useRef(false)
    // The last framing *requested* by the `camera` prop, not the internal state: that is what says
    // whether there is something to play. Comparing with the state would read the clamp's
    // correction as a new order.
    const requestedCameraRef = useRef<IsoCamera | null>(camera)
    // What the camera effect just pushed into the state, so the order the host just gave is not
    // sent back to it: it knows it already, and sending it back loops if the host persists it.
    const pushedCameraRef = useRef<IsoCamera | null>(null)
    const { animating, durationMs: transitionMs, animate, cancel: cancelAnim } = useTransientTransition()
    const [isPanning, setIsPanning] = useState(false)
    const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 })

    // Narrows the initial zoom on mobile without breaking hydration (SSR always renders the desktop
    // value, the client narrows it on mount only). A restored framing wins, otherwise every mobile
    // reload would overwrite the saved zoom while keeping the pan. fitToContent wins too: its
    // measure of the container already covers every width, this step would distort it.
    useEffect(() => {
        if (restoredRef.current || fitToContent) return
        if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setZoom(initialZoomMobile)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const { left: anchorLeft, top: anchorTop } = worldAnchor
    const anchorFrac = useMemo(() => anchorFraction({ left: anchorLeft, top: anchorTop }), [anchorLeft, anchorTop])

    const anchorFracRef = useRef(anchorFrac)
    anchorFracRef.current = anchorFrac

    const contentBox = useMemo(() => contentWorldBox(placedTiles, containers, WORLD_OFFSET), [placedTiles, containers])
    const panBounds = useMemo(() => panBoundsFor(contentBox, showViewControls), [showViewControls, contentBox])

    const contentBoxRef = useRef(contentBox)
    contentBoxRef.current = contentBox
    const panBoundsRef = useRef(panBounds)
    panBoundsRef.current = panBounds

    const clampPan = useCallback(
        (p: Point, z: number) => {
            const container = containerRef.current
            if (!container) return p
            return clampPanToBounds(p, z, container.getBoundingClientRect(), anchorFracRef.current, panBoundsRef.current)
        },
        [containerRef]
    )

    // As soon as the user frames the board, the restore phase is over: without this, a board left
    // empty (contentBox null for good) would keep the reactive clamp off forever.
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
                // Trackpad pinch, or Cmd/Ctrl + mouse wheel: zoom.
                setZoom(z => Math.min(ISO_ZOOM.max, Math.max(ISO_ZOOM.min, z - e.deltaY * 0.001)))
            } else {
                // Two-finger swipe: smooth 2D pan, with macOS inertia for free.
                const z = zoomRef.current
                setPan(p => clampPan({ x: p.x - e.deltaX / z, y: p.y - e.deltaY / z }, z))
            }
        }
        container.addEventListener('wheel', handleWheel, { passive: false })
        return () => container.removeEventListener('wheel', handleWheel)
    }, [gestures, clampPan, beginGesture, containerRef])

    // Zooming out widens the world viewport, and the content can move (a Box created, moved or
    // deleted): the pan is bounded again so no empty edge shows and no content becomes unreachable.
    // Until a restored framing has seen real content, panBounds is the MIN_HALF_* floor and would
    // pull a legitimately far pan back to the origin: wait for contentBox.
    useEffect(() => {
        if (restorePendingRef.current) {
            if (!contentBox) return
            restorePendingRef.current = false
        }
        setPan(p => clampPan(p, zoom))
    }, [zoom, clampPan, panBounds, contentBox])

    const onCameraChangeRef = useRef(onCameraChange)
    onCameraChangeRef.current = onCameraChange

    // Driven camera: read again on every change of **value**. The dependencies are scalar on
    // purpose: a host that computes its framing during render passes a new object every time, and
    // `setPan` with a new object is never Object.is-equal, so the loop would be infinite.
    useEffect(() => {
        if (!camera) return
        // True even when the prop arrives after mount: the host owns the framing, the mobile step
        // and fitToContent step aside for good.
        restoredRef.current = true

        const previous = requestedCameraRef.current
        requestedCameraRef.current = camera
        if (previous && previous.zoom === camera.zoom && previous.pan.x === camera.pan.x && previous.pan.y === camera.pan.y) return

        // The zoom is not bounded to the gesture's ISO_ZOOM: those are limits of manipulation, not a
        // constraint of the scene, and a host that asks for more knows what it frames.
        const nextPan = clampPan(camera.pan, camera.zoom)
        // A first framing is set, not played: gliding from an arbitrary default would show a shot
        // the scene never had.
        if (previous) animate(cameraTransitionMs)
        pushedCameraRef.current = { pan: nextPan, zoom: camera.zoom }
        setZoom(camera.zoom)
        setPan(nextPan)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [camera?.zoom, camera?.pan.x, camera?.pan.y, cameraTransitionMs, clampPan, animate])

    // Compared by value and never consumed: clampPan always returns a new object, so a zoom change
    // brings back a `pan` of the same value here, which a one-shot filter would leak to the host.
    useEffect(() => {
        const pushed = pushedCameraRef.current
        if (pushed && pushed.zoom === zoom && pushed.pan.x === pan.x && pushed.pan.y === pan.y) return
        onCameraChangeRef.current?.({ pan, zoom })
    }, [pan, zoom])

    // Read through a ref: the host's cover changes without the recenter, an order, having to replay.
    const frameInsetRef = useRef(frameInset)
    frameInsetRef.current = frameInset

    // The safety net when the user got lost: fits the view to the content.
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
    }, [clampPan, initialZoomDesktop, beginFraming, containerRef])

    // The value at mount is the reference: what triggers is the change. Compared with the last value
    // handled and not left to the dependencies alone, because recenterView changes identity and
    // would replay the framing without the host asking for anything.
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
            // A cover that would eat almost the whole canvas leaves nothing to centre in: fall back
            // on the middle of the container.
            const insetRight = request.insetRight && request.insetRight < rect.width * 0.75 ? request.insetRight : 0
            const pan = { x: -(box.left + box.width / 2) - insetRight / 2 / nextZoom, y: -(box.top + box.height / 2) }
            setZoom(nextZoom)
            setPan(clampPan(pan, nextZoom))
        },
        [beginFraming, clampPan, initialZoomDesktop, containerRef]
    )

    const focusNonceRef = useRef(focusRequest?.nonce)
    useEffect(() => {
        if (!focusRequest || focusRequest.nonce === focusNonceRef.current) return
        focusNonceRef.current = focusRequest.nonce
        focusTile(focusRequest)
    }, [focusRequest, focusTile])

    const { left: insetLeft, right: insetRight } = frameInset
    // The first framing is set, the next ones glide: only at mount does a scene come from nowhere.
    // After that, a reframing always answers something the user just saw move (a panel opening and
    // taking its band, a window being resized), and jumping the zoom and centre while the cause
    // glides reads as a stall. `animate()` only arms the CSS transition, without setting
    // `userFramed`: the automatic framing stays at work, unlike with `beginFraming`.
    const fittedRef = useRef(false)
    // Framing measured on the container (fitToContent), at mount then on every resize. It depends on
    // the container's size only: the content box is read through a ref, so a change of tiles (which
    // tells a step of a story) never moves the camera.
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
    }, [fitToContent, initialZoomDesktop, clampPan, insetLeft, insetRight, animate, containerRef])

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
            // The label stands on the top-left edge of the diamond: keep its height in the frame.
            const box = { ...diamond, top: diamond.top - TILE_W }
            const inset = { left: frameInsetRef.current.left, right: Math.max(frameInsetRef.current.right, insetRight) }
            const camera = fitCamera(box, layoutBox(container), CONTAINER_FOCUS_MAX_ZOOM, TILE_W, inset)
            setZoom(camera.zoom)
            setPan(clampPan(camera.pan, camera.zoom))
        },
        [beginFraming, clampPan, containerRef]
    )

    const viewNonceRef = useRef(viewRequest?.nonce)
    useEffect(() => {
        if (!viewRequest || viewRequest.nonce === viewNonceRef.current) return
        viewNonceRef.current = viewRequest.nonce
        if (viewRequest.kind === 'fitContainer') focusContainer(viewRequest.containerId, viewRequest.insetRight)
        else stepZoom(viewRequest.kind === 'zoomIn' ? 'in' : 'out', KEY_ZOOM_TRANSITION_MS)
    }, [viewRequest, focusContainer, stepZoom])

    const startPan = useCallback(
        (e: ReactPointerEvent) => {
            if (locked) return
            beginGesture()
            setIsPanning(true)
            panStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
        },
        [pan, beginGesture, locked]
    )

    const panWithPointer = (clientX: number, clientY: number) => {
        const dx = (clientX - panStart.current.x) / zoom
        const dy = (clientY - panStart.current.y) / zoom
        setPan(clampPan({ x: panStart.current.panX + dx, y: panStart.current.panY + dy }, zoom))
    }

    const endPan = () => setIsPanning(false)

    const panByTouch = useCallback(
        (dx: number, dy: number) => {
            beginGesture()
            const z = zoomRef.current
            setPan(p => clampPan({ x: p.x + dx / z, y: p.y + dy / z }, z))
        },
        [clampPan, beginGesture]
    )

    const zoomByPinch = useCallback(
        (scaleFactor: number) => {
            beginGesture()
            setZoom(z => Math.min(ISO_ZOOM.max, Math.max(ISO_ZOOM.min, z * scaleFactor)))
        },
        [beginGesture]
    )

    return { zoom, pan, anchorFrac, animating, transitionMs, isPanning, startPan, panWithPointer, endPan, panByTouch, zoomByPinch, zoomIn, zoomOut, recenterView }
}
