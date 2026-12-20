'use client'

import { useId, type CSSProperties } from 'react'
import { BUDDY_STICKER_MIN_SIZE, BUDDY_STICKER_SHARE, hashUnit } from '../../iso'
import { SantaHat } from '../../../festive/SantaHat'
import { useFestive } from '../../../festive/festive'
import type { BuddyLook } from '../../types'
import { BUDDY_GEOMETRY } from './BuddyArt'
import { BUDDY_FACE_CENTER, BuddyFace } from './BuddyFace'
import { BUDDY_STATE_COLOR, hashedBuddyLook, shade, type BuddyMood } from './buddy-look'
import { useBuddyLookOf } from './buddy-looks'
import { ChromeDefs, ChromeWall, KnitDefs, MATERIAL_RADIUS, MATERIAL_SIDE, MaterialFilter } from './BuddyMaterial'
import { StickerInk } from './BuddySticker'

// The front wall is the iso wall the face is painted on, drawn square to the viewer and 1.75 times
// larger, so the face keeps its proportions.
const SCALE = 1.75
const WALL_W = BUDDY_GEOMETRY.halfW * SCALE
const WALL_H = BUDDY_GEOMETRY.depth * SCALE
// The top, seen from a little above: its back edge narrower than its front one.
const TOP_DEPTH = 34
const BACK_W = WALL_W * 0.8
const CX = 50
const TOP_Y = 38
const WALL_Y = TOP_Y + TOP_DEPTH
const VIEW = { x: 4, y: 26, w: 92, h: 92 }
const LEFT = CX - WALL_W / 2
const RIGHT = CX + WALL_W / 2
// The square of the block alone, as wide as it and centred on its height.
const BLOCK_VIEW = { x: LEFT, y: TOP_Y - (WALL_W - (WALL_Y + WALL_H - TOP_Y)) / 2, w: WALL_W, h: WALL_W }
// The pixels a unit of the drawing needs for a material's fibres to be lit: a smaller buddy is drawn
// this large and scaled down, or its fur turns to mush.
const FIBRE_DETAIL = 1.25
// The sticker lies on the top seen from above, as wide a share of it as on the board, foreshortened
// by the top's depth against its mean width.
const TOP_W = (BACK_W + WALL_W) / 2
const STICKER_SIDE = (TOP_W * BUDDY_STICKER_SHARE) / Math.SQRT2
const STICKER_CENTRE = { x: CX, y: TOP_Y + TOP_DEPTH * 0.52 }
const STICKER_FORESHORTENING = TOP_DEPTH / TOP_W
// Under this size the board draws a buddy without its lights, and a sticker's icon with a thicker line.
const BOLD_STICKER_BELOW = 40

function roundedPolygon(points: { x: number; y: number }[], radius: number) {
    const fmt = (p: { x: number; y: number }) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`
    const toward = (from: { x: number; y: number }, to: { x: number; y: number }) => {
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

type FrontBuddyProps = {
    agentId: string
    // Drawn instead of the look its coworker wears, as AgentBuddy's.
    look?: BuddyLook
    mood?: BuddyMood
    size: number
    // `view` leaves room around the block for what stands on it; `block` fills the square with the
    // block, as a face in a row.
    framing?: 'view' | 'block'
    alive?: boolean
}

// The buddy turned to face you: the same block, colour, material and face as on the board, its
// face wall square to the viewer and its top seen from a little above. A 2D transform of the iso
// drawing cannot give this view, so it is drawn on its own.
export function FrontBuddy({ agentId, look: shownLook, mood = 'idle', size, framing = 'view', alive = true }: FrontBuddyProps) {
    const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
    const wornLook = useBuddyLookOf(agentId)
    const santaHat = useFestive()
    const worn = { ...hashedBuddyLook(agentId), ...(shownLook ?? wornLook) }
    const material = worn.material ?? 'classic'
    const classic = material === 'classic'
    const glass = material === 'glass'
    const chrome = material === 'chrome'
    const knit = material === 'knit'
    // Fur is lit from the top-left: a brighter top, a deeper foot, a soft light over the body.
    const fur = material === 'fluffy'
    // A face keeps its own colour whatever the coworker is doing: only its eyes say it.
    const identity = worn.color
    const body = classic ? BUDDY_STATE_COLOR.idle : identity
    const top = shade(identity, classic ? -0.12 : 0.06)
    const radius = (MATERIAL_RADIUS[material] ?? 9) * 0.7
    const view = framing === 'block' ? BLOCK_VIEW : VIEW
    const drawn = classic ? size : Math.max(size, FIBRE_DETAIL * view.w)
    const detail = drawn / view.w

    const topShape = roundedPolygon(
        [
            { x: CX - BACK_W / 2, y: TOP_Y },
            { x: CX + BACK_W / 2, y: TOP_Y },
            { x: RIGHT, y: WALL_Y },
            { x: LEFT, y: WALL_Y },
        ],
        radius,
    )
    const silhouette = roundedPolygon(
        [
            { x: CX - BACK_W / 2, y: TOP_Y },
            { x: CX + BACK_W / 2, y: TOP_Y },
            { x: RIGHT, y: WALL_Y },
            { x: RIGHT, y: WALL_Y + WALL_H },
            { x: LEFT, y: WALL_Y + WALL_H },
            { x: LEFT, y: WALL_Y },
        ],
        radius,
    )
    const [lit, fold] = MATERIAL_SIDE[material]
    const wallLight = fur ? 0.08 : lit[1]
    const wallShade = fur ? -0.28 : fold[1] - 0.1
    const scaledDown: CSSProperties | undefined = drawn > size ? { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left', transform: `scale(${size / drawn})` } : undefined

    const svg = (
        <svg
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            width={drawn}
            height={drawn}
            aria-hidden
            data-buddy-alive={alive ? '' : undefined}
            data-buddy-still={alive ? undefined : ''}
            style={{ overflow: 'visible', ['--iso-buddy-body' as string]: 'var(--iso-buddy-mascot-body)', ['--buddy-delay' as string]: `${(-hashUnit(agentId, 7) * 7.3).toFixed(2)}s`, ...scaledDown }}
        >
            <defs>
                <linearGradient id={`${uid}-wall`} x1="0" y1={WALL_Y} x2="0" y2={WALL_Y + WALL_H} gradientUnits="userSpaceOnUse">
                    <stop offset="0%" style={{ stopColor: shade(body, wallLight) }} />
                    <stop offset="100%" style={{ stopColor: shade(body, wallShade) }} />
                </linearGradient>
                <linearGradient id={`${uid}-wall-sides`} x1={LEFT} x2={RIGHT} y1="0" y2="0" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#000" stopOpacity="0.22" />
                    <stop offset="12%" stopColor="#000" stopOpacity="0" />
                    <stop offset="88%" stopColor="#000" stopOpacity="0" />
                    <stop offset="100%" stopColor="#000" stopOpacity="0.3" />
                </linearGradient>
                {chrome ? (
                    <ChromeDefs uid={uid} tint={{ color: identity, share: 20 }} depth={WALL_H} />
                ) : (
                    <radialGradient id={`${uid}-top`} cx="42%" cy="40%" r="75%">
                        <stop offset="0%" style={{ stopColor: shade(top, glass ? 0.5 : fur ? 0.3 : 0.12) }} />
                        <stop offset="100%" style={{ stopColor: shade(top, glass ? 0.1 : fur ? 0.04 : -0.04) }} />
                    </radialGradient>
                )}
                {fur && (
                    <radialGradient id={`${uid}-light`} cx="0.3" cy="0.15" r="0.7">
                        <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
                        <stop offset="1" stopColor="#fff" stopOpacity="0" />
                    </radialGradient>
                )}
                <clipPath id={`${uid}-body`}>
                    <path d={silhouette} />
                </clipPath>
                <clipPath id={`${uid}-top-clip`}>
                    <path d={topShape} />
                </clipPath>
                {!classic && <MaterialFilter id={`${uid}-material`} material={material} detail={detail} />}
                {knit && <KnitDefs uid={uid} color={body} />}
            </defs>

            <ellipse cx={CX} cy={WALL_Y + WALL_H + 3} rx={WALL_W * 0.46} ry={4} fill="#000" opacity={fur ? 0.16 : 0.22} filter="blur(2px)" />

            <g filter={classic ? undefined : `url(#${uid}-material)`}>
                <g clipPath={`url(#${uid}-body)`}>
                    {chrome ? (
                        <g transform={`translate(${LEFT} ${WALL_Y}) scale(${WALL_W / BUDDY_GEOMETRY.halfW} 1)`}>
                            <ChromeWall uid={uid} side="left" geometry={{ base: { x: 0, y: 0 }, halfW: BUDDY_GEOMETRY.halfW, halfH: BUDDY_GEOMETRY.halfH, depth: WALL_H, radius }} />
                        </g>
                    ) : (
                        <>
                            <rect x={LEFT - 2} y={WALL_Y - 2} width={WALL_W + 4} height={WALL_H + 4} fill={`url(#${uid}-wall)`} fillOpacity={glass ? 0.62 : 1} />
                            <rect x={LEFT - 2} y={WALL_Y - 2} width={WALL_W + 4} height={WALL_H + 4} fill={`url(#${uid}-wall-sides)`} />
                        </>
                    )}
                    {knit && <rect x={LEFT - 2} y={WALL_Y - 2} width={WALL_W + 4} height={WALL_H + 4} fill={`url(#${uid}-knit)`} />}
                </g>
                <path d={topShape} fill={`url(#${uid}-top)`} fillOpacity={glass ? 0.72 : 1} />
                {knit && <path d={topShape} fill={`url(#${uid}-knit)`} />}
                {classic && <path d={topShape} fill="none" stroke="#fff" strokeOpacity={0.2} strokeWidth={0.7} />}
                {chrome && <path d={topShape} fill="none" stroke="#fff" strokeOpacity={0.9} strokeWidth={0.55} />}
                {glass && <ellipse cx={CX - 12} cy={TOP_Y + 9} rx={14} ry={2.6} fill="#fff" fillOpacity={0.5} />}
                {fur && <path d={silhouette} fill={`url(#${uid}-light)`} />}
            </g>

            <g clipPath={`url(#${uid}-body)`}>
                <g transform={`translate(${CX - BUDDY_FACE_CENTER * SCALE} ${WALL_Y}) scale(${SCALE})`}>
                    <BuddyFace uid={uid} eyes={worn.eyes} mouth={worn.mouth} mood={mood} depth={BUDDY_GEOMETRY.depth} light={shade(identity, 0.35)} lit tint={identity} />
                </g>
            </g>

            {worn.sticker && size >= BUDDY_STICKER_MIN_SIZE && (
                <g clipPath={`url(#${uid}-top-clip)`}>
                    <g transform={`translate(${STICKER_CENTRE.x} ${STICKER_CENTRE.y}) scale(1 ${STICKER_FORESHORTENING.toFixed(3)})`}>
                        <StickerInk uid={uid} sticker={worn.sticker} side={STICKER_SIDE} bold={size < BOLD_STICKER_BELOW} />
                    </g>
                </g>
            )}

            {santaHat && !worn.sticker && <SantaHat uid={uid} fit={{ cx: CX, cy: TOP_Y + TOP_DEPTH * 0.55, rx: BACK_W * 0.48, ry: TOP_DEPTH * 0.32, height: 36 }} lit />}
        </svg>
    )
    if (!scaledDown) return svg
    return (
        <span aria-hidden className="relative inline-block shrink-0" style={{ width: size, height: size }}>
            {svg}
        </span>
    )
}
