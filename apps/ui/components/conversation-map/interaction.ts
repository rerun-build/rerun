import { settledLayout, type Graph, type MapNode, type Positions } from './graph'
import { fit, painter, zoomAt, type MapFilters, type MapCamera } from './paint'

type Drag = { pointer: number; startX: number; startY: number; dx: number; dy: number; node?: MapNode; moved: boolean }
export type MapSnapshot = { points: Positions; camera: MapCamera; width: number; height: number }
type Options = MapFilters & { onSelect: (id: string | null) => void }

// Keep the interaction loop independent of React. Input is accumulated synchronously,
// then drawn once per frame. At rest there is no timer, simulation or polling.
export function mountGraph(svg: SVGSVGElement, canvas: HTMLCanvasElement, graph: Graph, previous: MapSnapshot | null) {
    const targets = svg.firstElementChild as SVGGElement
    const model = settledLayout(graph, previous?.points)
    const restore = model.restored && previous ? previous.camera : null
    const { nodes, simulation } = model
    const byId = new Map(nodes.map(n => [n.id, n]))
    const paint = painter(canvas, targets, model)
    let width = 0,
        height = 0
    let initial: MapCamera, camera: MapCamera, options: Options
    let drag: Drag | null = null,
        hover: string | null = null
    let frame = 0,
        moving = false,
        moved = true,
        themeChanged = true

    function render() {
        frame = 0
        if (themeChanged) {
            paint.theme()
            themeChanged = false
        }
        if (moving) {
            simulation.tick()
            moved = true
            moving = simulation.alpha() > 0.01
            if (moving) request()
        }
        paint.draw(camera, initial.k, options, hover, moved, moving, drag?.node)
        moved = false
    }
    function request() {
        if (!frame) frame = requestAnimationFrame(render)
    }
    function frameSelection() {
        const agent = options.selected ? byId.get(options.selected) : undefined
        const matches = options.matches
        if (matches?.size)
            camera = fit(
                nodes.filter(n => matches.has(n.id)),
                width,
                height
            )
        else if (agent && !agent.sessionId)
            camera = fit(
                nodes.filter(n => n === agent || agent.adjacent.has(n.id)),
                width,
                height
            )
        else camera = initial
    }
    function resize(w: number, h: number) {
        width = w
        height = h
        paint.resize(w, h)
        initial = fit(nodes, w, h)
        if (options) frameSelection()
        request()
    }
    function update(next: Options) {
        const agent = (id?: string) => (id && !byId.get(id)?.sessionId ? id : null)
        if (options && next.matches === options.matches && next.selected === options.selected && next.appearance === options.appearance && next.linking === options.linking) {
            options = next
            return
        }
        const first = !options
        const reset = first || options.matches !== next.matches || agent(options.selected) !== agent(next.selected)
        options = next
        if (first && restore && previous?.width === width && previous.height === height) camera = restore
        else if (reset) {
            hover = null
            frameSelection()
        }
        request()
    }

    function zoom(factor: number, x = width / 2, y = height / 2) {
        if (drag) return
        camera = zoomAt(camera, factor, x, y, initial.k)
        hover = null
        request()
    }
    function reset() {
        camera = initial = fit(nodes, width, height)
        hover = null
        request()
    }
    function wheel(e: WheelEvent) {
        e.preventDefault()
        const rect = svg.getBoundingClientRect()
        const amount = e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 0.015 : 0.002)
        zoom(Math.exp(-Math.max(-0.45, Math.min(0.45, amount))), e.clientX - rect.left, e.clientY - rect.top)
    }
    function point(event: Event) {
        return byId.get((event.target as Element).getAttribute('data-point') ?? '')
    }
    function atPointer(e: PointerEvent) {
        const rect = svg.getBoundingClientRect()
        return paint.hit(e.clientX - rect.left, e.clientY - rect.top, e.pointerType === 'touch' ? 14 : 7)
    }
    function down(e: PointerEvent) {
        if (e.button !== 0 || drag) return
        const node = atPointer(e)
        const dx = e.clientX - camera.x - (node?.x ?? 0) * camera.k
        const dy = e.clientY - camera.y - (node?.y ?? 0) * camera.k
        drag = { pointer: e.pointerId, startX: e.clientX, startY: e.clientY, node, dx, dy, moved: false }
        svg.setPointerCapture(e.pointerId)
    }
    function move(e: PointerEvent) {
        if (!drag) {
            const id = atPointer(e)?.id ?? null
            if (e.pointerType !== 'touch' && hover !== id) {
                hover = id
                svg.style.cursor = id ? 'pointer' : ''
                request()
            }
            return
        }
        if (drag.pointer !== e.pointerId) return
        if (!drag.moved) {
            if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return
            drag.moved = true
            svg.style.cursor = 'grabbing'
            hover = drag.node?.id ?? null
        }
        const x = e.clientX - drag.dx,
            y = e.clientY - drag.dy
        if (drag.node) {
            // A stationary press should settle just like a released drag.
            simulation.alpha(0.13)
            moving = true
            drag.node.fx = (x - camera.x) / camera.k
            drag.node.fy = (y - camera.y) / camera.k
        } else camera = { k: camera.k, x, y }
        request()
    }
    function up(e: PointerEvent) {
        if (!drag || e.pointerId !== drag.pointer) return
        const state = drag
        drag = null
        svg.style.removeProperty('cursor')
        hover = null
        if (state.moved && state.node) {
            // Include the last pointer sample even if pointerup beat the next frame.
            state.node.x = state.node.fx ?? state.node.x
            state.node.y = state.node.fy ?? state.node.y
            state.node.fx = state.node.fy = null
            simulation.alpha(0.09)
            moving = true
        } else if (!state.moved && e.type === 'pointerup') options.onSelect(state.node?.id ?? null)
        request()
    }
    function leave() {
        if (!drag) svg.style.removeProperty('cursor')
        if (!drag && hover) {
            hover = null
            request()
        }
    }
    function focus(e: FocusEvent) {
        const node = point(e)
        if (!node || !(e.target as Element).matches(':focus-visible')) return
        hover = node.id
        const x = node.x * camera.k,
            y = node.y * camera.k
        if (x + camera.x < 55 || y + camera.y < 60 || x + camera.x > width - 55 || y + camera.y > height - 75) camera = { k: camera.k, x: width / 2 - x, y: height / 2 - y }
        request()
    }
    function keys(e: KeyboardEvent) {
        if (e.ctrlKey || e.metaKey || e.altKey || drag) return
        const dir: Record<string, [number, number]> = { ArrowLeft: [48, 0], ArrowRight: [-48, 0], ArrowUp: [0, 48], ArrowDown: [0, -48] }
        const node = point(e)
        if (node && (e.key === 'Enter' || e.key === ' ')) {
            hover = null
            options.onSelect(node.id)
        } else if (dir[e.key]) camera = { ...camera, x: camera.x + dir[e.key][0], y: camera.y + dir[e.key][1] }
        else if (e.key === '+' || e.key === '=') zoom(1.25)
        else if (e.key === '-') zoom(0.8)
        else if (e.key === '0') reset()
        else return
        e.preventDefault()
        request()
    }

    resize(svg.clientWidth, svg.clientHeight)
    const observer = new ResizeObserver(([entry]) => {
        const rect = entry.contentRect
        if (rect.width !== width || rect.height !== height || canvas.width !== Math.round(rect.width * Math.min(devicePixelRatio, 2))) resize(rect.width, rect.height)
    })
    observer.observe(svg)
    const refreshTheme = () => {
        themeChanged = true
        request()
    }
    const theme = new MutationObserver(refreshTheme)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    const controller = new AbortController()
    const { signal } = controller
    document.fonts.addEventListener('loadingdone', refreshTheme, { signal })
    canvas.addEventListener('transitionend', refreshTheme, { signal })
    svg.addEventListener('wheel', wheel, { passive: false, signal })
    svg.addEventListener('pointerdown', down, { signal })
    svg.addEventListener('pointermove', move, { signal })
    svg.addEventListener('pointerup', up, { signal })
    svg.addEventListener('pointercancel', up, { signal })
    svg.addEventListener('lostpointercapture', up, { signal })
    svg.addEventListener('pointerleave', leave, { signal })
    svg.addEventListener('focusin', focus, { signal })
    svg.addEventListener('focusout', leave, { signal })
    svg.addEventListener('keydown', keys, { signal })
    svg.addEventListener(
        'click',
        e => {
            if (e.detail === 0 && point(e)) options.onSelect(point(e)!.id)
        },
        { signal }
    )
    return {
        update,
        zoom,
        reset,
        dispose() {
            controller.abort()
            cancelAnimationFrame(frame)
            observer.disconnect()
            theme.disconnect()
            simulation.stop()
            svg.style.removeProperty('cursor')
            return { points: nodes.map(({ id, box, x, y }) => ({ id, box, x, y })), camera, width, height }
        },
    }
}
