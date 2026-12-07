'use client'

import { memo, useMemo } from 'react'
import { DEFAULT_SPAN, ISO_DIM_MS, ISO_DIM_OPACITY, hashUnit, isPlaced } from '../iso'
import { axisToWorld, routeAround, tileAxis, tileAxisBox, type AxisBox, type AxisPoint } from '../link-route'
import type { Container, Tile, TileLink, WorldOffset } from '../types'

// Period of the dotted "current" pattern: dash length + gap length. Animating the dash offset over
// exactly one period loops without a visible jump.
const DASH = '6 16'
const DASH_PERIOD = 22

const DEFAULT_COLOR = '#38bdf8'

// Length of the "cable" comet, proportional to the cable but capped: on a very long link a proportional
// trail would turn into a line, on a very short one it would vanish.
const CABLE_TAIL_RATIO = 0.16
const CABLE_TAIL_MIN = 8
const CABLE_TAIL_MAX = 26
// The vertices of the travelled path are rounded: offset-rotate follows the tangent, and on a sharp
// angle the trail would swing at once instead of turning.
const CABLE_CORNER_RADIUS = 5
// Duration of a cable's connect-in when it carries an appearDelay.
export const CABLE_DRAW_MS = 420

type TileLinksProps = {
    tiles: Tile[]
    liveLinks: TileLink[]
    containers: Container[]
    worldOffset: WorldOffset
    svgHalfW: number
    svgHalfH: number
    // Nothing flows: no current along the beams, no comet along the cables. Those layers cost even frozen.
    reducedMotion?: boolean
}

type Link = {
    // The bare pair, source→target. Two links of different variants on the same pair share it: it sets the
    // comet's rhythm, which must not depend on what is lit on top.
    id: string
    key: string
    source: Tile
    target: Tile
    variant: 'beam' | 'cable'
    appearDelay: number
    color?: string
}

// Each cable has its own speed, its own pause and its own starting point in the cycle: two cables never
// pulse together and never realign.
function cableTiming(id: string) {
    const travel = 1.7 + hashUnit(id, 1) * 1.5
    const rest = 0.5 + hashUnit(id, 2) * 2
    const period = travel + rest
    return { period, travelRatio: travel / period, phase: hashUnit(id, 3) * period }
}

type ScreenPoint = { x: number; y: number }
type Route = { link: Link; points: ScreenPoint[]; d: string; length: number }

function distance(a: ScreenPoint, b: ScreenPoint) {
    return Math.hypot(b.x - a.x, b.y - a.y)
}

function polylineLength(points: ScreenPoint[]) {
    let total = 0
    for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i])
    return total
}

// Point at `length` from `from` towards `to`; a negative length extends the other way.
function towards(from: ScreenPoint, to: ScreenPoint, length: number): ScreenPoint {
    const d = distance(from, to) || 1
    return { x: from.x + ((to.x - from.x) / d) * length, y: from.y + ((to.y - from.y) / d) * length }
}

// Path travelled by the comet: the visible stroke extended at both ends, so it enters and leaves the
// cable instead of appearing and vanishing in place. The extensions run into the tiles, which are
// painted above the links.
function cometPath(points: ScreenPoint[], overshoot: number) {
    const all = [
        towards(points[0], points[1], -overshoot),
        ...points,
        towards(points[points.length - 1], points[points.length - 2], -overshoot),
    ]
    const at = (p: ScreenPoint) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`
    let d = `M ${at(all[0])}`
    for (let i = 1; i < all.length - 1; i++) {
        const radius = Math.min(CABLE_CORNER_RADIUS, distance(all[i - 1], all[i]) / 2, distance(all[i], all[i + 1]) / 2)
        d += ` L ${at(towards(all[i], all[i - 1], radius))} Q ${at(all[i])} ${at(towards(all[i], all[i + 1], radius))}`
    }
    return `${d} L ${at(all[all.length - 1])}`
}

export const TileLinks = memo(function TileLinks({ tiles, liveLinks, containers, worldOffset, svgHalfW, svgHalfH, reducedMotion }: TileLinksProps) {
    // One link per source→target pair *and per variant*: a cable is an installation, a beam is the call
    // going through it, and both coexist on the same pair: the beam then sits exactly over the cable's path,
    // which stays plugged in below. So deduplication only applies to two identical links.
    const links = useMemo<Link[]>(() => {
        const tileById = new Map(tiles.map(t => [t.id, t]))
        const byKey = new Map<string, Link>()
        const add = (sourceId: string | null, targetId: string, variant: 'beam' | 'cable', appearDelay: number, color?: string) => {
            if (!sourceId || sourceId === targetId) return
            const source = tileById.get(sourceId)
            const target = tileById.get(targetId)
            if (!source || !target) return
            if (!isPlaced(source.position) || !isPlaced(target.position)) return
            const id = `${sourceId}->${targetId}`
            const key = `${variant}:${id}`
            if (!byKey.has(key)) byKey.set(key, { id, key, source, target, variant, appearDelay, color })
        }
        for (const l of liveLinks) add(l.source, l.target, l.variant ?? 'beam', l.appearDelay ?? 0, l.color)
        // Cables first: a beam is painted over the plumbing it runs through.
        return Array.from(byKey.values()).sort((a, b) => Number(a.variant === 'beam') - Number(b.variant === 'beam'))
    }, [tiles, liveLinks])

    const containerColorById = useMemo(() => {
        const m = new Map<string, string>()
        for (const c of containers) m.set(c.id, c.color)
        return m
    }, [containers])

    // The path only depends on where the tiles are. `tiles` changes identity on every coworker status, so
    // the paths are kept as long as this key does not move.
    const geometryKey = useMemo(() => tiles.map(tile => `${tile.id}:${tile.position.col}:${tile.position.row}:${tile.span ?? DEFAULT_SPAN}`).join('|'), [tiles])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a fresh cache each time the board moves
    const routeCache = useMemo(() => new Map<string, AxisPoint[]>(), [geometryKey])

    // Screen geometry of each link, in the SVG's frame (origin shifted by svgHalfW/H). The comet layer is a
    // sibling of the SVG set on the same origin, so it shares these coordinates.
    const routes = useMemo<Route[]>(() => {
        const out: Route[] = []
        // A link goes around the other placed tiles: running over a coworker muddles the reading of the board.
        // One pair keeps a single path, shared by the beam and the cable.
        let boxById: Map<string, AxisBox> | undefined
        for (const link of links) {
            let route = routeCache.get(link.id)
            if (!route) {
                boxById ??= new Map(tiles.map(tile => [tile.id, tileAxisBox(tile)]))
                const obstacles: AxisBox[] = []
                for (const [id, box] of boxById) if (id !== link.source.id && id !== link.target.id) obstacles.push(box)
                route = routeAround(tileAxis(link.source), tileAxis(link.target), obstacles)
                routeCache.set(link.id, route)
            }
            if (route.length < 2) continue
            const points = route.map(point => {
                const world = axisToWorld(point, worldOffset)
                return { x: world.x + svgHalfW, y: world.y + svgHalfH }
            })
            out.push({ link, points, d: points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' '), length: polylineLength(points) })
        }
        return out
    }, [links, tiles, routeCache, worldOffset, svgHalfW, svgHalfH])

    if (routes.length === 0) return null

    const cables = reducedMotion ? [] : routes.filter(route => route.link.variant === 'cable')

    return (
        <>
            <svg
                className="absolute pointer-events-none"
                style={{ left: -svgHalfW, top: -svgHalfH, overflow: 'visible' }}
                width={svgHalfW * 2}
                height={svgHalfH * 2}
            >
                <defs>
                    <filter id="agentlink-glow" x="-50%" y="-50%" width="200%" height="200%">
                        <feGaussianBlur stdDeviation="2" />
                    </filter>
                </defs>
                {routes.map(({ link, d, length }) => {
                    const color = link.color ?? (link.source.containerId ? containerColorById.get(link.source.containerId) : undefined) ?? DEFAULT_COLOR

                    // A link has no dimming of its own: it takes its ends'. A cable left lit towards a faded tile reads as
                    // a plug hanging in the air.
                    const dim = link.source.dimmed || link.target.dimmed

                    // "cable" variant: small, thin, discreet cable with no end marker. The path lives in the ground plane,
                    // so a dot at the end would stick out below the block's silhouette as soon as the link reaches a
                    // camera-facing face. The current comet lives in the HTML layer below.
                    if (link.variant === 'cable') {
                        return (
                            <path
                                key={link.key}
                                d={d}
                                fill="none"
                                strokeWidth={1}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                // The cable draws itself instead of appearing. "backwards" keeps it retracted during its wait, and the
                                // absence of "forwards" hands it back to the inline strokeDashoffset (0, i.e. drawn) once done.
                                strokeDasharray={link.appearDelay > 0 ? length : undefined}
                                strokeDashoffset={link.appearDelay > 0 ? 0 : undefined}
                                style={{
                                    stroke: link.color ?? 'rgb(var(--iso-glint) / 0.18)',
                                    opacity: dim ? ISO_DIM_OPACITY : undefined,
                                    transition: `opacity ${ISO_DIM_MS}ms ease`,
                                    ...(link.appearDelay > 0
                                        ? {
                                              ['--iso-cable-length' as string]: `${length}`,
                                              animation: `iso-cable-draw ${CABLE_DRAW_MS}ms ease-out ${link.appearDelay}ms backwards`,
                                          }
                                        : {}),
                                }}
                            />
                        )
                    }

                    return (
                        // Fade-in: a beam is mounted the instant the call starts, and would otherwise pop in the middle of the
                        // board. A beam placed together with its tile carries the same appearDelay as a cable, "backwards"
                        // keeping it off while the tile finishes falling.
                        <g
                            key={link.key}
                            style={{
                                animation: `iso-appear 220ms ease ${link.appearDelay}ms backwards`,
                                opacity: dim ? ISO_DIM_OPACITY : undefined,
                                transition: `opacity ${ISO_DIM_MS}ms ease`,
                            }}
                        >
                            {/* Sheath */}
                            <path d={d} fill="none" style={{ stroke: 'rgb(var(--iso-glint) / 0.12)' }} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                            {/* Glow: source container colour, blurred */}
                            <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" opacity={0.55} filter="url(#agentlink-glow)" />
                            {/* Current: dashes flowing from the source to the destination */}
                            {!reducedMotion && (
                                <path
                                    d={d}
                                    className="iso-link-current"
                                    fill="none"
                                    stroke={color}
                                    strokeWidth={1.5}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeDasharray={DASH}
                                    opacity={0.95}
                                    style={{ ['--iso-link-dash-period' as string]: `${DASH_PERIOD}` }}
                                />
                            )}
                        </g>
                    )
                })}
            </svg>
            {/* Current comets: one element per cable, moved along the path via offset-distance. This property
                resolves to a transform and composes on the GPU, whereas an animated stroke-dashoffset would repaint
                the whole path every frame. */}
            {cables.length > 0 && (
                <div className="absolute pointer-events-none" style={{ left: -svgHalfW, top: -svgHalfH }}>
                    {cables.map(({ link, points, length }) => {
                        const dim = link.source.dimmed || link.target.dimmed
                        const { period, travelRatio, phase } = cableTiming(link.id)
                        const tail = Math.min(CABLE_TAIL_MAX, Math.max(CABLE_TAIL_MIN, length * CABLE_TAIL_RATIO))
                        const travel = (travelRatio * 100).toFixed(1)
                        // Current does not flow in a cable not yet plugged in. The delay is carried by a veil rather than by the
                        // comet: its own animations already have a fill-mode, which would park it lit at the cable's entry during
                        // the wait. The veil is static, so the comet is always positioned against the layer, not against it.
                        const veil =
                            link.appearDelay > 0 ? { opacity: 0, animation: `iso-appear 200ms ease ${link.appearDelay + CABLE_DRAW_MS}ms forwards` } : undefined
                        return (
                            <div key={link.key} style={veil}>
                                {/* A separate layer for the dimming: the veil already carries an opacity animation, and the two
                                    multiply instead of fighting over the same property. */}
                                <div style={{ opacity: dim ? ISO_DIM_OPACITY : undefined, transition: `opacity ${ISO_DIM_MS}ms ease` }}>
                                    <div
                                        className="iso-cable-comet"
                                        style={{
                                            width: tail,
                                            offsetPath: `path("${cometPath(points, tail)}")`,
                                            animationDuration: `${period.toFixed(2)}s`,
                                            animationDelay: `-${phase.toFixed(2)}s`,
                                            // One set of keyframes serves every cable: the travel / pause share, specific to each, is carried by the
                                            // easing. The second easing switches the comet off the instant it ends its run.
                                            animationTimingFunction: `linear(0 0%, 1 ${travel}%, 1 100%), linear(0 0%, 0 ${travel}%, 1 ${travel}%, 1 100%)`,
                                        }}
                                    />
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </>
    )
})
