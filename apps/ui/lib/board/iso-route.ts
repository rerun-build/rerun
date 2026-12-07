import { dedupe, routeLink, tileAxis, type AxisPoint, type AxisTile } from '@rerun/ui/iso-grid/link-route'

// Link routing, and the predicates that tell what a route meets: enough to choose where to place a tile
// while knowing in advance the cable it will draw.
//
// Routing lives in the package (`@rerun/ui/iso-grid/link-route`), the one `TileLinks` draws.
// `routeBetween` keeps its simple elbow, which the rendering leaves only to go around a tile: a cable
// placed so as to pass under no tile is therefore drawn as is, while a beam that crosses one makes a
// detour this placement does not see.

export { routeHitsBox, tileAxisBox } from '@rerun/ui/iso-grid/link-route'

// Duration of the plugging of a cable that carries an appearDelay.
export const CABLE_DRAW_MS = 420

export function routeBetween(source: AxisTile, target: AxisTile): AxisPoint[] {
    return dedupe(routeLink(tileAxis(source), tileAxis(target)))
}

// All the geometry is done in (u,v) and never in pixels: axisToWorld is affine, so it preserves
// intersections, but it would introduce floating-point noise. In (u,v) the coordinates of a route are
// multiples of 1/4 (span and half are 1/2 or 1, the mid of a Z halves), so exact dyadics in float64:
// the orientation tests are true equalities, and an epsilon would make no sense.

const cross = (a: AxisPoint, b: AxisPoint, c: AxisPoint) => (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u)

const samePoint = (a: AxisPoint, b: AxisPoint) => a.u === b.u && a.v === b.v

// Combined with cross(a,b,p) === 0, it means "p belongs to segment [a,b]", endpoints included.
const withinBounds = (a: AxisPoint, b: AxisPoint, p: AxisPoint) =>
    Math.min(a.u, b.u) <= p.u && p.u <= Math.max(a.u, b.u) && Math.min(a.v, b.v) <= p.v && p.v <= Math.max(a.v, b.v)

// 'proper': the two segments cross at a point interior to both. 'contact': they touch or overlap, and
// the contact points are then necessarily input endpoints, so exact. The point of a proper crossing is
// never computed: it would need a division, and no caller needs it.
export type SegmentHit = { kind: 'none' } | { kind: 'proper' } | { kind: 'contact'; points: AxisPoint[] }

export function segmentHit(a0: AxisPoint, a1: AxisPoint, b0: AxisPoint, b1: AxisPoint): SegmentHit {
    const d0 = cross(b0, b1, a0)
    const d1 = cross(b0, b1, a1)
    const d2 = cross(a0, a1, b0)
    const d3 = cross(a0, a1, b1)

    if (((d0 > 0 && d1 < 0) || (d0 < 0 && d1 > 0)) && ((d2 > 0 && d3 < 0) || (d2 < 0 && d3 > 0))) return { kind: 'proper' }

    const points: AxisPoint[] = []
    if (d0 === 0 && withinBounds(b0, b1, a0)) points.push(a0)
    if (d1 === 0 && withinBounds(b0, b1, a1)) points.push(a1)
    if (d2 === 0 && withinBounds(a0, a1, b0)) points.push(b0)
    if (d3 === 0 && withinBounds(a0, a1, b1)) points.push(b1)

    return points.length > 0 ? { kind: 'contact', points } : { kind: 'none' }
}

// A route and the identity of the tile it starts from, to recognise a bundle.
export type AxisRoute = { points: AxisPoint[]; sourceId: string }

// The trunk: the starting portion that two routes from the same tile travel together. routeLink always
// puts its first point at the middle of a face, so two cables leaving by the same side share their
// anchor and overlap until the second one forks. That is a fork, not a crossing, and forbidding it
// would make placement impossible as soon as an agent has two tools on the same side.
type Trunk = { origin: AxisPoint; du: number; dv: number; length: number }

function trunkOf(a: AxisRoute, b: AxisRoute): Trunk | null {
    if (a.sourceId !== b.sourceId) return null
    if (a.points.length < 2 || b.points.length < 2) return null
    if (!samePoint(a.points[0], b.points[0])) return null

    const origin = a.points[0]
    const pa = { u: a.points[1].u - origin.u, v: a.points[1].v - origin.v }
    const pb = { u: b.points[1].u - origin.u, v: b.points[1].v - origin.v }
    // Route segments are axis-aligned: the Manhattan length is the length, and the unit direction has
    // its components in {0, ±1}, so it stays exact.
    const la = Math.abs(pa.u) + Math.abs(pa.v)
    const lb = Math.abs(pb.u) + Math.abs(pb.v)
    if (la === 0 || lb === 0) return null

    // Two exits by different faces: no trunk, only the shared anchor is tolerated.
    const sameDirection = pa.u * pb.v - pa.v * pb.u === 0 && pa.u * pb.u + pa.v * pb.v > 0
    return { origin, du: pa.u / la, dv: pa.v / la, length: sameDirection ? Math.min(la, lb) : 0 }
}

function onTrunk(point: AxisPoint, trunk: Trunk) {
    const du = point.u - trunk.origin.u
    const dv = point.v - trunk.origin.v
    const along = du * trunk.du + dv * trunk.dv
    return du * trunk.dv - dv * trunk.du === 0 && along >= 0 && along <= trunk.length
}

export function routesCross(a: AxisRoute, b: AxisRoute): boolean {
    const trunk = trunkOf(a, b)

    for (let i = 0; i + 1 < a.points.length; i++) {
        for (let j = 0; j + 1 < b.points.length; j++) {
            const hit = segmentHit(a.points[i], a.points[i + 1], b.points[j], b.points[j + 1])
            if (hit.kind === 'none') continue
            // A transversal crossing cannot fall on the trunk: two segments there are collinear, so
            // never transversal.
            if (hit.kind === 'proper') return true
            if (trunk && hit.points.every(point => onTrunk(point, trunk))) continue
            return true
        }
    }

    return false
}
