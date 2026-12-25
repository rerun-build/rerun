import { BUDDY_GEOMETRY } from './BuddyArt'

type Point = { x: number; y: number }

// The front wall is the iso wall the face is painted on, drawn square to the viewer and 1.75 times
// larger, so the face keeps its proportions.
export const SCALE = 1.75
export const WALL_W = BUDDY_GEOMETRY.halfW * SCALE
export const WALL_H = BUDDY_GEOMETRY.depth * SCALE
// The top, seen from a little above: its back edge narrower than its front one.
export const TOP_DEPTH = 34
export const BACK_W = WALL_W * 0.8
export const CX = 50
export const TOP_Y = 38
export const WALL_Y = TOP_Y + TOP_DEPTH
export const LEFT = CX - WALL_W / 2
export const RIGHT = CX + WALL_W / 2
// The square of the block alone, as wide as it and centred on its height.
export const BLOCK_VIEW = { x: LEFT, y: TOP_Y - (WALL_W - (WALL_Y + WALL_H - TOP_Y)) / 2, w: WALL_W, h: WALL_W }

function roundedPolygon(points: Point[], radius: number) {
    const fmt = (p: Point) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`
    const toward = (from: Point, to: Point) => {
        const length = Math.hypot(to.x - from.x, to.y - from.y)
        const t = Math.min(0.5, radius / length)
        return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
    }
    let d = ''
    points.forEach((corner, i) => {
        const before = toward(corner, points[(i + points.length - 1) % points.length])
        const after = toward(corner, points[(i + 1) % points.length])
        d += `${i ? ' L' : 'M'}${fmt(before)} Q${fmt(corner)} ${fmt(after)}`
    })
    return `${d} Z`
}

// The top of the block and its whole outline, their corners rounded by `radius`.
export function frontBlockShapes(radius: number) {
    const backLeft = { x: CX - BACK_W / 2, y: TOP_Y }
    const backRight = { x: CX + BACK_W / 2, y: TOP_Y }
    return {
        top: roundedPolygon([backLeft, backRight, { x: RIGHT, y: WALL_Y }, { x: LEFT, y: WALL_Y }], radius),
        silhouette: roundedPolygon([backLeft, backRight, { x: RIGHT, y: WALL_Y }, { x: RIGHT, y: WALL_Y + WALL_H }, { x: LEFT, y: WALL_Y + WALL_H }, { x: LEFT, y: WALL_Y }], radius),
    }
}
