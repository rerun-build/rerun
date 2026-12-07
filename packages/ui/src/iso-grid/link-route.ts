import { DEFAULT_SPAN, TILE_H, TILE_W } from './iso'

const HALF_W = TILE_W / 2
const HALF_H = TILE_H / 2

// Coordinates along the two iso axes: u follows the "col" axis, v the "row" axis. The centre of a tile
// of footprint span anchored at (col,row) is at (col + span/2, row + span/2), and its diamond extends
// span/2 on either side along each axis. An edge of the diamond is therefore a constant u or v, and its
// midpoint (the centre of a face) is where a segment aligned on the other axis crosses it.
export type TileAxis = { u: number; v: number; half: number }
export type AxisPoint = { u: number; v: number }

// Typed on its shape rather than on Tile: a candidate cell, not yet a tile, must be routable.
export type AxisTile = { position: { col: number; row: number }; span?: number }

export function tileAxis(tile: AxisTile): TileAxis {
    const span = tile.span ?? DEFAULT_SPAN
    return { u: tile.position.col + span / 2, v: tile.position.row + span / 2, half: span / 2 }
}

// Same screen convention as tileBox/ContainerBlock: isoPosition().left + TILE_W/2.
export function axisToWorld(point: AxisPoint, worldOffset: { left: number; top: number }) {
    return {
        x: (point.u - point.v) * HALF_W + HALF_W + worldOffset.left,
        y: (point.u + point.v) * HALF_H + worldOffset.top,
    }
}

// Cable path between two tiles, in segments aligned on the grid axes. The ends sit at the middle of a
// face (never towards a corner): a segment can only serve as an exit if it is long enough to cross its
// tile's diamond, otherwise the other segment pierces the block, off the face centre. So the simple
// elbow is tried on each axis, then, if neither fits, a Z path that enters perpendicularly on both sides.
export function routeLink(source: TileAxis, target: TileAxis): AxisPoint[] {
    const du = target.u - source.u
    const dv = target.v - source.v
    const su = Math.sign(du) || 1
    const sv = Math.sign(dv) || 1

    if (Math.abs(du) >= source.half && Math.abs(dv) > target.half) {
        return [
            { u: source.u + su * source.half, v: source.v },
            { u: target.u, v: source.v },
            { u: target.u, v: target.v - sv * target.half },
        ]
    }

    if (Math.abs(dv) >= source.half && Math.abs(du) > target.half) {
        return [
            { u: source.u, v: source.v + sv * source.half },
            { u: source.u, v: target.v },
            { u: target.u - su * target.half, v: target.v },
        ]
    }

    if (Math.abs(du) >= source.half + target.half) {
        const from = source.u + su * source.half
        const to = target.u - su * target.half
        const mid = (from + to) / 2
        return [
            { u: from, v: source.v },
            { u: mid, v: source.v },
            { u: mid, v: target.v },
            { u: to, v: target.v },
        ]
    }

    if (Math.abs(dv) >= source.half + target.half) {
        const from = source.v + sv * source.half
        const to = target.v - sv * target.half
        const mid = (from + to) / 2
        return [
            { u: source.u, v: from },
            { u: source.u, v: mid },
            { u: target.u, v: mid },
            { u: target.u, v: to },
        ]
    }

    return [
        { u: source.u, v: source.v },
        { u: target.u, v: target.v },
    ]
}

export function dedupe(points: AxisPoint[]) {
    return points.filter((point, index) => index === 0 || point.u !== points[index - 1].u || point.v !== points[index - 1].v)
}

// A tile's footprint at (u,v): an axis-aligned square that projects exactly onto its diamond on screen.
export type AxisBox = { u0: number; v0: number; u1: number; v1: number }

export function tileAxisBox(tile: AxisTile): AxisBox {
    const span = tile.span ?? DEFAULT_SPAN
    return { u0: tile.position.col, v0: tile.position.row, u1: tile.position.col + span, v1: tile.position.row + span }
}

function axisBoxOf(tile: TileAxis): AxisBox {
    return { u0: tile.u - tile.half, v0: tile.v - tile.half, u1: tile.u + tile.half, v1: tile.v + tile.half }
}

// Liang-Barsky: the parametric clip handles segments parallel to a band without dividing by zero, the
// common case here since every route is axis-aligned. `margin` grows the square; at 0 even grazing an
// edge counts, since a cable lying on a diamond's edge disappears under the block's silhouette, which is
// painted above the links.
function segmentHitsBox(a: AxisPoint, b: AxisPoint, box: AxisBox, margin = 0): boolean {
    const u0 = box.u0 - margin
    const u1 = box.u1 + margin
    const v0 = box.v0 - margin
    const v1 = box.v1 + margin
    const du = b.u - a.u
    const dv = b.v - a.v
    let t0 = 0
    let t1 = 1

    const clip = (p: number, q: number) => {
        if (p === 0) return q >= 0
        const r = q / p
        if (p < 0) {
            if (r > t1) return false
            if (r > t0) t0 = r
        } else {
            if (r < t0) return false
            if (r < t1) t1 = r
        }
        return true
    }

    return clip(-du, a.u - u0) && clip(du, u1 - a.u) && clip(-dv, a.v - v0) && clip(dv, v1 - a.v) && t0 <= t1
}

export function routeHitsBox(points: AxisPoint[], box: AxisBox, margin = 0): boolean {
    for (let i = 0; i + 1 < points.length; i++) {
        if (segmentHitsBox(points[i], points[i + 1], box, margin)) return true
    }
    return false
}

// Detour: when routeLink's elbow crosses another tile, a path is searched (A*) on the lattice of
// half-cells. Footprint edges fall on integers, so a line at x.5 runs along a tile without touching it
// and a one-cell corridor lets a path through. The lattice is stored in integers x2: no floating-point
// coordinates, and rendered points stay multiples of 1/2.

// A turn costs one cell: between two paths of equal length, the one with fewer elbows wins.
const TURN_COST = 2
// A step in the one-cell band behind a tile (north side, higher on screen) costs double: the block's
// volume is painted over the floor there, and the path would hide.
const SHADOW_COST = 1
const SHADOW_DEPTH = 2
// Search margins around the two tiles, then around the whole board if the first fails.
const NEAR_MARGIN = 8
const FAR_MARGIN = 4
const MAX_NODES = 120_000
const MAX_EXPANSIONS = 60_000
// Beyond this, the detour keeps the elbow: a loop around a whole group no longer says which pair it
// links, an elbow grazing a tile does.
const MAX_DETOUR_RATIO = 3
const MAX_DETOUR_EXTRA = 6

const DIRS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
] as const

type LatticeBox = { u0: number; v0: number; u1: number; v1: number }
type Anchor = { u: number; v: number; dir: number }

const toLattice = (box: AxisBox): LatticeBox => ({ u0: box.u0 * 2, v0: box.v0 * 2, u1: box.u1 * 2, v1: box.v1 * 2 })

// The middles of the four faces, each with the direction leaving the tile.
function anchorsOf(tile: TileAxis): Anchor[] {
    const u = tile.u * 2
    const v = tile.v * 2
    const h = tile.half * 2
    return [
        { u: u + h, v, dir: 0 },
        { u: u - h, v, dir: 1 },
        { u, v: v + h, dir: 2 },
        { u, v: v - h, dir: 3 },
    ]
}

// Minimum number of turns to go from an oriented state to a point. A U-turn costs only one turn in this
// lattice (the next step changes direction once).
function turnsTo(dir: number, du: number, dv: number): number {
    if (du === 0 && dv === 0) return 0
    const alongU = du !== 0 && DIRS[dir][0] === Math.sign(du)
    const alongV = dv !== 0 && DIRS[dir][1] === Math.sign(dv)
    if (du === 0 || dv === 0) return alongU || alongV ? 0 : 1
    return alongU || alongV ? 1 : 2
}

// Why a search returned nothing: 'exhausted' and 'too-big' give a wider area its chance, 'budget' does
// not, since a wider area would cost at least as much.
type SearchFailure = 'exhausted' | 'too-big' | 'budget'

function search(source: TileAxis, target: TileAxis, boxes: LatticeBox[], obstacles: LatticeBox[], bounds: LatticeBox): AxisPoint[] | SearchFailure {
    const width = bounds.u1 - bounds.u0 + 1
    const height = bounds.v1 - bounds.v0 + 1
    if (width <= 0 || height <= 0) return 'exhausted'
    if (width * height > MAX_NODES) return 'too-big'

    const cell = (u: number, v: number) => (v - bounds.v0) * width + (u - bounds.u0)
    const inBounds = (u: number, v: number) => u >= bounds.u0 && u <= bounds.u1 && v >= bounds.v0 && v <= bounds.v1

    const blocked = new Uint8Array(width * height)
    const shadow = new Uint8Array(width * height)
    for (const box of boxes) {
        for (let v = Math.max(box.v0, bounds.v0); v <= Math.min(box.v1, bounds.v1); v++) {
            for (let u = Math.max(box.u0, bounds.u0); u <= Math.min(box.u1, bounds.u1); u++) blocked[cell(u, v)] = 1
        }
    }
    for (const box of obstacles) {
        for (let v = Math.max(box.v0 - SHADOW_DEPTH, bounds.v0); v <= Math.min(box.v1, bounds.v1); v++) {
            for (let u = Math.max(box.u0 - SHADOW_DEPTH, bounds.u0); u <= Math.min(box.u1, bounds.u1); u++) shadow[cell(u, v)] = 1
        }
    }

    const starts = anchorsOf(source).filter(a => inBounds(a.u, a.v))
    const goals = anchorsOf(target).filter(a => inBounds(a.u, a.v))
    // Face middles sit on their tile's edge: they are reopened, being the only doors.
    for (const a of starts) blocked[cell(a.u, a.v)] = 0
    const goalCells = new Set<number>()
    for (const a of goals) {
        blocked[cell(a.u, a.v)] = 0
        goalCells.add(cell(a.u, a.v))
    }

    // Remaining distance and turns: without the turns, the whole rectangle between two tiles offset on
    // both axes ties, and the search walks all of it.
    const heuristic = (u: number, v: number, dir: number) => {
        let best = Infinity
        for (const g of goals) {
            const du = g.u - u
            const dv = g.v - v
            best = Math.min(best, Math.abs(du) + Math.abs(dv) + TURN_COST * turnsTo(dir, du, dv))
        }
        return best
    }

    const states = width * height * 4
    const cost = new Float64Array(states).fill(Infinity)
    const parent = new Int32Array(states).fill(-1)
    const heap = new MinHeap()

    for (const a of starts) {
        const state = cell(a.u, a.v) * 4 + a.dir
        cost[state] = 0
        heap.push(state, heuristic(a.u, a.v, a.dir))
    }

    let expansions = 0
    while (heap.size > 0) {
        const { state, priority } = heap.pop()
        const c = state >> 2
        const dir = state & 3
        const u = (c % width) + bounds.u0
        const v = Math.floor(c / width) + bounds.v0
        if (priority > cost[state] + heuristic(u, v, dir)) continue
        if (goalCells.has(c)) return trace(state, parent, width, bounds)
        if (++expansions > MAX_EXPANSIONS) return 'budget'

        for (let next = 0; next < 4; next++) {
            const nu = u + DIRS[next][0]
            const nv = v + DIRS[next][1]
            if (!inBounds(nu, nv)) continue
            const nc = cell(nu, nv)
            if (blocked[nc]) continue
            const step = 1 + (shadow[nc] ? SHADOW_COST : 0) + (next === dir ? 0 : TURN_COST)
            const nextState = nc * 4 + next
            const nextCost = cost[state] + step
            if (nextCost >= cost[nextState]) continue
            cost[nextState] = nextCost
            parent[nextState] = state
            heap.push(nextState, nextCost + heuristic(nu, nv, next))
        }
    }
    return 'exhausted'
}

function trace(end: number, parent: Int32Array, width: number, bounds: LatticeBox): AxisPoint[] {
    const cells: number[] = []
    for (let state = end; state !== -1; state = parent[state]) cells.push(state >> 2)
    cells.reverse()

    const points = cells.map(c => ({ u: ((c % width) + bounds.u0) / 2, v: (Math.floor(c / width) + bounds.v0) / 2 }))
    return points.filter((point, i) => {
        if (i === 0 || i === points.length - 1) return true
        const prev = points[i - 1]
        const next = points[i + 1]
        return !((prev.u === point.u && point.u === next.u) || (prev.v === point.v && point.v === next.v))
    })
}

function union(boxes: LatticeBox[], margin: number): LatticeBox {
    return {
        u0: Math.min(...boxes.map(b => b.u0)) - margin,
        v0: Math.min(...boxes.map(b => b.v0)) - margin,
        u1: Math.max(...boxes.map(b => b.u1)) + margin,
        v1: Math.max(...boxes.map(b => b.v1)) + margin,
    }
}

function pathLength(points: AxisPoint[]) {
    let total = 0
    for (let i = 1; i < points.length; i++) total += Math.abs(points[i].u - points[i - 1].u) + Math.abs(points[i].v - points[i - 1].v)
    return total
}

// The path of a link that crosses none of the `obstacles` (the board's other tiles). routeLink's elbow
// remains the rule: a detour is searched only if it touches a tile, and the elbow is used again if no
// reasonable detour exists.
export function routeAround(source: TileAxis, target: TileAxis, obstacles: AxisBox[]): AxisPoint[] {
    const direct = dedupe(routeLink(source, target))
    if (!obstacles.some(box => routeHitsBox(direct, box))) return direct

    const ends = [toLattice(axisBoxOf(source)), toLattice(axisBoxOf(target))]
    const others = obstacles.map(toLattice)
    const boxes = [...ends, ...others]

    let detour = search(source, target, boxes, others, union(ends, NEAR_MARGIN * 2))
    if (detour === 'exhausted' || detour === 'too-big') detour = search(source, target, boxes, others, union(boxes, FAR_MARGIN * 2))
    if (typeof detour === 'string' || detour.length < 2) return direct
    return pathLength(detour) <= MAX_DETOUR_RATIO * pathLength(direct) + MAX_DETOUR_EXTRA ? detour : direct
}

class MinHeap {
    private states: number[] = []
    private priorities: number[] = []

    get size() {
        return this.states.length
    }

    push(state: number, priority: number) {
        this.states.push(state)
        this.priorities.push(priority)
        let i = this.states.length - 1
        while (i > 0) {
            const up = (i - 1) >> 1
            if (this.priorities[up] <= priority) break
            this.swap(i, up)
            i = up
        }
    }

    pop() {
        const top = { state: this.states[0], priority: this.priorities[0] }
        const lastState = this.states.pop()!
        const lastPriority = this.priorities.pop()!
        if (this.states.length > 0) {
            this.states[0] = lastState
            this.priorities[0] = lastPriority
            let i = 0
            for (;;) {
                const l = 2 * i + 1
                const r = l + 1
                let min = i
                if (l < this.states.length && this.priorities[l] < this.priorities[min]) min = l
                if (r < this.states.length && this.priorities[r] < this.priorities[min]) min = r
                if (min === i) break
                this.swap(i, min)
                i = min
            }
        }
        return top
    }

    private swap(a: number, b: number) {
        ;[this.states[a], this.states[b]] = [this.states[b], this.states[a]]
        ;[this.priorities[a], this.priorities[b]] = [this.priorities[b], this.priorities[a]]
    }
}
