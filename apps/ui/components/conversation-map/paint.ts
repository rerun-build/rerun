import type { Graph, MapNode } from './graph'

export type Appearance = { size: number; opacity: number; labels: number }
export type MapFilters = { appearance: Appearance; linking: boolean; selected?: string; matches: Set<string> | null }
export type MapCamera = { x: number; y: number; k: number }

export function fit(points: MapNode[], width: number, height: number): MapCamera {
    if (!points.length) return { x: width / 2, y: height / 2, k: 1 }
    let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity
    for (const { x, y } of points) {
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
    }
    const k = Math.max(0.12, Math.min(2, (width - 124) / (right - left || 1), (height - 136) / (bottom - top || 1)))
    return { k, x: width / 2 - ((left + right) * k) / 2, y: height / 2 - ((top + bottom) * k) / 2 }
}

export function zoomAt(view: MapCamera, factor: number, x: number, y: number, initial: number): MapCamera {
    const k = Math.max(initial * 0.35, Math.min(Math.max(5, initial * 7), view.k * factor))
    return { k, x: x - ((x - view.x) * k) / view.k, y: y - ((y - view.y) * k) / view.k }
}

// One row of the spatial index covers roughly one line of text. Narrow-phase
// checks still use the measured bounds, including for CJK and proportional fonts.
export class Occupancy {
    private rows: number[][] = []
    clear() {
        for (const row of this.rows) if (row) row.length = 0
    }
    add(x: number, y: number, w: number, h: number) {
        for (let r = Math.max(0, Math.floor((y - h) / 24)); r <= Math.floor((y + h) / 24); r++) {
            const row = (this.rows[r] ??= [])
            row.push(x - w, y - h, x + w, y + h)
        }
    }
    free(x: number, y: number, w: number, h: number) {
        for (let r = Math.max(0, Math.floor((y - h) / 24)); r <= Math.floor((y + h) / 24); r++) {
            const row = this.rows[r]
            if (!row) continue
            for (let i = 0; i < row.length; i += 4) {
                if (row[i] < x + w && row[i + 2] > x - w && row[i + 1] < y + h && row[i + 3] > y - h) return false
            }
        }
        return true
    }
}

type Target = { x: number; y: number; r: number; labelX: number; labelY: number; half: number }

// Choose the nearest visible mark, not the last SVG hit area in DOM order. A printed
// title takes precedence over a neighbouring point's invisible margin.
export function closestTarget<T extends Target>(dots: T[], x: number, y: number, margin: number) {
    let inside: T | undefined, label: T | undefined, near: T | undefined
    let inner = Infinity,
        outer = Infinity
    for (const p of dots) {
        if (Math.abs(y - p.labelY) <= 10 && Math.abs(x - p.labelX) <= p.half) label = p
        const dx = x - p.x,
            dy = y - p.y
        if (Math.abs(dx) > p.r + margin || Math.abs(dy) > p.r + margin) continue
        const distance = dx * dx + dy * dy
        if (distance <= p.r * p.r && distance < inner) {
            inside = p
            inner = distance
        } else if (distance <= (p.r + margin) ** 2 && distance < outer) {
            near = p
            outer = distance
        }
    }
    return inside ?? label ?? near
}

export function painter(canvas: HTMLCanvasElement, targets: SVGGElement, { nodes, edges }: Graph) {
    const ctx = canvas.getContext('2d', { alpha: false })!
    const dots = nodes.map((n, i) => ({
        n,
        target: targets.children[i] as SVGCircleElement,
        x: 0,
        y: 0,
        r: 0,
        active: true,
        label: n.title.length > 34 ? Array.from(n.title).slice(0, 33).join('') + '…' : n.title,
        half: 0,
        labelX: NaN,
        labelY: NaN,
        color: '',
    }))
    const links = edges.map(e => ({ a: dots[e.source.index!], b: dots[e.target.index!] }))
    const ordered = [...dots].sort((a, b) => Number(!!a.n.sessionId) - Number(!!b.n.sessionId) || b.n.radius - a.n.radius)
    const occupied = new Occupancy()
    const hubs = new Occupancy()

    // Store paths in world space. Panning and wheel input only change the transform.
    function makePaths(focus: (typeof dots)[number] | undefined, matches: MapFilters['matches']) {
        const faint = new Path2D(),
            regular = new Path2D(),
            direct = new Path2D(),
            hot = new Path2D()
        for (const { a, b } of links) {
            const path = focus && (a === focus || b === focus) ? hot : focus || (!a.active && !b.active) ? faint : a.n.sessionId ? direct : regular
            path.moveTo(a.n.x, a.n.y)
            path.lineTo(b.n.x, b.n.y)
        }
        return { faint, regular, direct, hot, focus, matches }
    }
    let paths: ReturnType<typeof makePaths> | undefined
    const hit = (x: number, y: number, margin: number) => closestTarget(dots, x, y, margin)?.n
    let background: string, foreground: string, normal: string, bold: string
    let width = 0,
        height = 0,
        previousScale = -1,
        previousView: MapCamera | null = null

    function theme() {
        const style = getComputedStyle(canvas)
        background = style.backgroundColor
        foreground = style.color
        normal = '500 13px ' + style.fontFamily
        bold = '600 14px ' + style.fontFamily
        const palette = new Map<string, string>()
        ctx.font = bold
        for (const p of dots) {
            if (!palette.has(p.n.box)) palette.set(p.n.box, getComputedStyle(p.target).color)
            p.color = palette.get(p.n.box)!
            p.half = Math.ceil(ctx.measureText(p.label).width / 2) + 4
        }
    }
    function resize(w: number, h: number) {
        width = w
        height = h
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.round(w * ratio)
        canvas.height = Math.round(h * ratio)
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
        ctx.textAlign = 'center'
        ctx.lineJoin = 'round'
    }

    // Lines, marks and text share a single high-DPI surface. The SVG keeps one focusable
    // target per node. Panning changes a single transform there, not every edge or point.
    function draw(view: MapCamera, initial: number, { appearance, matches, selected, linking }: MapFilters, hover: string | null, moved: boolean, moving: boolean, dragged?: MapNode) {
        if (!width || !height) return
        const { k } = view
        const scale = (Math.min(2.1, Math.max(0.75, Math.sqrt(k))) * appearance.size) / 100
        const focus = dots.find(p => p.n.id === (hover ?? (linking ? null : selected)))
        // Keep other candidates readable when choosing a conversation to connect.
        const isolated = linking ? undefined : focus
        const anchor = focus && view === previousView && !moved && !dragged && Number.isFinite(focus.labelY) ? { x: focus.labelX, y: focus.labelY } : null
        if (view !== previousView) {
            targets.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${k})`)
            previousView = view
        }
        ctx.globalAlpha = 1
        ctx.fillStyle = background
        ctx.fillRect(0, 0, width, height)
        occupied.clear()
        hubs.clear()
        const updateHits = Math.abs(previousScale - scale / k) > 0.1 * previousScale
        for (const p of dots) {
            const { n, target } = p
            p.x = n.x * k + view.x
            p.y = n.y * k + view.y
            p.r = n.radius * scale
            p.active = isolated ? p === isolated || isolated.n.adjacent.has(n.id) : !matches || matches.has(n.id)
            p.labelY = NaN
            // Pointer hit tests use the current canvas coordinates. While the simulation
            // runs, only the dragged keyboard target needs immediate DOM writes.
            if ((moved && !moving) || n === dragged) {
                target.cx.baseVal.value = n.x
                target.cy.baseVal.value = n.y
            }
            if (updateHits) target.r.baseVal.value = (p.r + 1) / k
            if (p.x + p.r >= 0 && p.x - p.r < width && p.y + p.r >= 0 && p.y - p.r < height) {
                occupied.add(p.x, p.y, p.r + 1, p.r + 1)
                if (!n.sessionId || p.r > 6) hubs.add(p.x, p.y, p.r + 1, p.r + 1)
            }
        }
        if (updateHits) previousScale = scale / k
        if (!paths || moved || paths.focus !== isolated || paths.matches !== matches) paths = makePaths(isolated, matches)
        const { faint, regular, direct, hot } = paths
        ctx.save()
        ctx.translate(view.x, view.y)
        ctx.scale(k, k)
        ctx.lineWidth = 1 / k
        ctx.strokeStyle = foreground
        for (const [path, alpha] of [
            [faint, 0.055],
            [regular, 0.16],
            [direct, 0.24],
        ] as const) {
            ctx.globalAlpha = (alpha * appearance.opacity) / 100
            ctx.stroke(path)
        }
        if (isolated) {
            ctx.globalAlpha = 0.85
            ctx.strokeStyle = isolated.color
            ctx.lineWidth = 1.5 / k
            ctx.stroke(hot)
        }
        ctx.restore()
        for (const p of dots) {
            const { x, y, r, n } = p
            if (x < -32 || y < -32 || x > width + 32 || y > height + 32) continue
            ctx.globalAlpha = p.active || selected === n.id ? 1 : 0.28
            ctx.fillStyle = p.color
            ctx.beginPath()
            ctx.arc(x, y, r, 0, Math.PI * 2)
            ctx.fill()
            if (!n.sessionId) {
                ctx.fillStyle = background
                ctx.beginPath()
                ctx.arc(x, y, r * 0.43, 0, Math.PI * 2)
                ctx.fill()
            }
            if (p === focus || n.id === selected) {
                ctx.beginPath()
                ctx.arc(x, y, r + 5, 0, Math.PI * 2)
                ctx.lineWidth = 1.5
                ctx.strokeStyle = p.color
                ctx.stroke()
            }
        }

        // Place the most informative labels first. A label never pushes a node around.
        const density = appearance.labels / 100
        const overview = k < initial * 0.68
        let remaining = Math.floor(Math.max(8, (((width * height) / 54000) * k) / initial) * density * density)
        let count = 0
        ctx.fillStyle = foreground
        ctx.strokeStyle = background
        ctx.lineWidth = 5
        function annotate(p: (typeof dots)[number], priority: boolean) {
            if (p.y < 0 || p.x < 0 || p.y > height || p.x > width) return
            if (!priority && p.n.sessionId && !matches && !isolated && (overview || remaining <= 0 || (p.n.adjacent.size < 3 && k * density < initial * 1.22 && count >= Math.min(14, dots.length / 3)))) return
            const x = Math.max(p.half, Math.min(width - p.half, p.x))
            const above = p.y - p.r - 15,
                below = p.y + p.r + 15
            let tx = x
            // Prefer empty space. At normal zoom a coworker name can also sit over
            // small dots, but never over another name or a hub.
            function place(space: Occupancy, gap: number) {
                if (below + gap < height - 12 && space.free(x, below + gap, p.half, 10)) return below + gap
                if (above - gap > 12 && space.free(x, above - gap, p.half, 10)) return above - gap
                if (priority || !p.n.sessionId || p.n.adjacent.size > 3) {
                    const offset = p.half + p.r + 5 + gap
                    for (const side of [p.x + offset, p.x - offset]) {
                        if (side - p.half < 4 || side + p.half > width - 4 || !space.free(side, p.y, p.half, 10)) continue
                        tx = side
                        return p.y
                    }
                }
                return null
            }
            let y = place(occupied, 0)
            if (y == null && !p.n.sessionId) y = overview ? (place(occupied, 12) ?? place(occupied, 24)) : place(hubs, 0)
            if (priority && anchor) {
                tx = anchor.x
                y = anchor.y
            }
            if (y == null) {
                if (!priority) return
                y = below < height - 12 ? below : above
            }
            p.labelX = tx
            p.labelY = y
            occupied.add(tx, y, p.half, 10)
            if (priority || !p.n.sessionId) hubs.add(tx, y, p.half, 10)
            ctx.font = priority || !p.n.sessionId ? bold : normal
            ctx.globalAlpha = 1
            ctx.strokeText(p.label, tx, y + 4.5)
            ctx.globalAlpha = priority || !p.n.sessionId ? 1 : 0.88
            ctx.fillText(p.label, tx, y + 4.5)
            if (p.n.sessionId) remaining--
            count++
        }
        if (focus) annotate(focus, true)
        if (density) for (const p of ordered) if (p.active && p !== focus) annotate(p, false)
    }
    return { resize, theme, draw, hit }
}
