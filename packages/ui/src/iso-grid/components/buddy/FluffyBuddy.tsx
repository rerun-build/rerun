'use client'

import { useId } from 'react'
import { cn } from '../../../cn'
import { hashUnit } from '../../iso'
import { BUDDY_GEOMETRY } from './BuddyArt'
import { BUDDY_FACE_CENTER, BuddyFace } from './BuddyFace'
import { hashedBuddyLook, shade } from './buddy-look'
import { useBuddyLookOf } from './buddy-looks'
import { BLOCK_VIEW, CX, frontBlockShapes, LEFT, RIGHT, SCALE, WALL_H, WALL_W, WALL_Y } from './front-block'

// FrontBuddy's block (its `fluffy` look, framed on the block as `De face`), filling its square.
const RADIUS = 14 * 0.7
const VIEW = `${BLOCK_VIEW.x} ${BLOCK_VIEW.y} ${BLOCK_VIEW.w} ${BLOCK_VIEW.h}`
const { top: TOP_SHAPE, silhouette: SILHOUETTE } = frontBlockShapes(RADIUS)

// The fibres of the fluffy wall, lit from the top-left: the top bright, the foot in shade.
const FLUFF = { lumps: 5, hair: 11, hairFrequency: 0.6, fibres: '0.9 0.35', fibreDepth: 1.15, soften: 0.35, fray: 3.4, sheen: 0.32 }

// A coworker seen from the front in a fluffy material, its face on the wall. It fills its box, so a title
// can size it in `em`; at a title's size there are pixels enough for the fibres without drawing it larger.
export function FluffyBuddy({ agentId, asleep = false, color: dressed, className }: { agentId: string; asleep?: boolean; color?: string; className?: string }) {
    const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
    const worn = { ...hashedBuddyLook(agentId), ...useBuddyLookOf(agentId) }
    const color = dressed ?? worn.color
    const top = shade(color, 0.06)

    return (
        <span className={cn('relative block', asleep && 'opacity-60 saturate-[0.2]', className)}>
            <svg viewBox={VIEW} aria-hidden data-buddy-alive="" className="absolute inset-0 size-full overflow-visible" style={{ ['--buddy-delay' as string]: `${(-hashUnit(agentId, 7) * 7.3).toFixed(2)}s` }}>
                <defs>
                    <linearGradient id={`${uid}-wall`} x1="0" y1={WALL_Y} x2="0" y2={WALL_Y + WALL_H} gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor={shade(color, 0.08)} />
                        <stop offset="100%" stopColor={shade(color, -0.28)} />
                    </linearGradient>
                    <linearGradient id={`${uid}-sides`} x1={LEFT} x2={RIGHT} y1="0" y2="0" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#000" stopOpacity="0.22" />
                        <stop offset="12%" stopColor="#000" stopOpacity="0" />
                        <stop offset="88%" stopColor="#000" stopOpacity="0" />
                        <stop offset="100%" stopColor="#000" stopOpacity="0.3" />
                    </linearGradient>
                    <radialGradient id={`${uid}-top`} cx="42%" cy="40%" r="75%">
                        <stop offset="0%" stopColor={shade(top, 0.3)} />
                        <stop offset="100%" stopColor={shade(top, 0.04)} />
                    </radialGradient>
                    <radialGradient id={`${uid}-light`} cx="0.3" cy="0.15" r="0.7">
                        <stop offset="0" stopColor="white" stopOpacity="0.3" />
                        <stop offset="1" stopColor="white" stopOpacity="0" />
                    </radialGradient>
                    <clipPath id={`${uid}-body`}>
                        <path d={SILHOUETTE} />
                    </clipPath>
                    <filter id={`${uid}-material`} filterUnits="userSpaceOnUse" x={-6} y={24} width={112} height={100} colorInterpolationFilters="sRGB">
                        <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves={2} seed={4} result="lumps" />
                        <feDisplacementMap in="SourceGraphic" in2="lumps" scale={FLUFF.lumps} xChannelSelector="R" yChannelSelector="G" result="body" />
                        <feTurbulence type="fractalNoise" baseFrequency={FLUFF.hairFrequency} numOctaves={2} seed={8} result="hair" />
                        <feDisplacementMap in="body" in2="hair" scale={FLUFF.hair} xChannelSelector="R" yChannelSelector="G" result="body" />
                        <feTurbulence type="fractalNoise" baseFrequency={FLUFF.fibres} numOctaves={2} seed={11} result="fibre-noise" />
                        <feDiffuseLighting in="fibre-noise" surfaceScale={FLUFF.fibreDepth} diffuseConstant={1.1} lightingColor="#fff" result="fibre-light">
                            <feDistantLight azimuth={225} elevation={58} />
                        </feDiffuseLighting>
                        <feComposite in="body" in2="fibre-light" operator="arithmetic" k1={1} result="body" />
                        <feGaussianBlur in="body" stdDeviation={FLUFF.soften} result="body" />
                        <feTurbulence type="fractalNoise" baseFrequency="1.5" numOctaves={1} seed={13} result="fray" />
                        <feDisplacementMap in="body" in2="fray" scale={FLUFF.fray} xChannelSelector="R" yChannelSelector="G" result="body" />
                        <feGaussianBlur in="SourceAlpha" stdDeviation={3.2} result="sheen-blur" />
                        <feComposite in="SourceAlpha" in2="sheen-blur" operator="arithmetic" k2={1} k3={-1} result="sheen-edge" />
                        <feFlood floodColor="#fff" floodOpacity={FLUFF.sheen} />
                        <feComposite in2="sheen-edge" operator="in" result="sheen" />
                        <feComposite in="sheen" in2="body" operator="over" />
                    </filter>
                </defs>

                <ellipse cx={CX} cy={WALL_Y + WALL_H + 3} rx={WALL_W * 0.46} ry={4} fill="#000" opacity={0.16} filter="blur(2px)" />

                <g filter={`url(#${uid}-material)`}>
                    <g clipPath={`url(#${uid}-body)`}>
                        <rect x={LEFT - 2} y={WALL_Y - 2} width={WALL_W + 4} height={WALL_H + 4} fill={`url(#${uid}-wall)`} />
                        <rect x={LEFT - 2} y={WALL_Y - 2} width={WALL_W + 4} height={WALL_H + 4} fill={`url(#${uid}-sides)`} />
                    </g>
                    <path d={TOP_SHAPE} fill={`url(#${uid}-top)`} />
                    <path d={SILHOUETTE} fill={`url(#${uid}-light)`} />
                </g>

                <g clipPath={`url(#${uid}-body)`}>
                    <g transform={`translate(${CX - BUDDY_FACE_CENTER * SCALE} ${WALL_Y}) scale(${SCALE})`}>
                        <BuddyFace uid={uid} eyes={worn.eyes} mouth={worn.mouth} mood={asleep ? 'asleep' : 'idle'} depth={BUDDY_GEOMETRY.depth} light={shade(color, 0.35)} lit tint={color} />
                    </g>
                </g>
            </svg>
        </span>
    )
}
