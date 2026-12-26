'use client'

import { memo } from 'react'
import { HandIcon, LockIcon, TriangleAlertIcon } from '../../icons'
import { Badge } from '../../primitives/badge'
import { BLOCK_HEIGHT, DEFAULT_SPAN, DIAMOND, ISO_DIM_MS, ISO_DIM_OPACITY, ISO_HALO_COLOR, TILE_H, TILE_W, hashUnit, isoPosition, tileTopLift, tileZ } from '../iso'
import { TileHalo } from './TileHalo'
import { TileBuddy, buddyBadgeTop } from './TileBuddy'
import { buddyActDelay } from './buddy/buddy-acting'
import { TileCountdownBadge } from './TileCountdownBadge'
import { buddyColor, buddyLook, buddyMood } from './buddy/buddy-look'
import type { Tile } from '../types'
import { useKitTranslations } from '../../locale'
import { tileStatusLabel } from '../status-label'

// Crossfade between the pictogram and the status bubble (see TileStatusBubble, same exit duration).
// The pictogram yields at once but waits for the bubble to be gone before coming back: without the
// delay it would show through the bubble while it fades out.
const BADGE_FADE_MS = 140
const BADGE_RETURN_DELAY_MS = 100

// The shine band, in a face's own light. `shade` is the share of light the face it runs on keeps: a
// `filter: brightness()` on the face darkened the band with it, and scaling the white by the same
// amount gives the exact same image without a separate render surface.
const shimmerGradient = (shade = 1) => {
    const white = Math.round(255 * shade)
    const sheen = (alpha: number) => `rgba(${white},${white},${white},${alpha})`
    return `linear-gradient(110deg, transparent 10%, ${sheen(0.08)} 20%, ${sheen(0.18)} 35%, ${sheen(0.25)} 50%, ${sheen(0.18)} 65%, ${sheen(0.08)} 80%, transparent 90%)`
}

// The two side faces are the block's colour, darkened. A `filter: brightness(k)` gave the same pixel at
// the cost of one render surface per face: thirty per page on the landing, for two flat fills that a
// colour mix computes identically (`color-mix` in sRGB multiplies each channel by `k` on an opaque
// colour, and every tile's is).
const SIDE_SHADE = { left: 0.7, right: 0.5 }

const shaded = (color: string, shade: number) => `color-mix(in srgb, ${color} ${shade * 100}%, #000)`
// Screen-vertical lines (90°) are the diamond's diagonal (vertex to vertex), so they read as diagonal on the iso face
const STRIPE_GRADIENT = 'repeating-linear-gradient(90deg, transparent 0, transparent 2px, rgb(var(--iso-tile-ink) / 0.1) 2px, rgb(var(--iso-tile-ink) / 0.1) 3px)'

type TileBlockProps = {
    tile: Tile
    selected: boolean
    hovered?: boolean
    isDragging?: boolean
    dragPosition?: { col: number; row: number }
    worldOffset: { left: number; top: number }
    // Placement "ghost" mode: transparent block levitating (combines selected + offline).
    // valid=false → red (outside container / collision), valid=true → grey.
    ghost?: { valid: boolean }
    // Keyboard selection (Enter/Space): mouse selection stays with the IsoGrid root hit-test, so only the
    // keyboard path is added here. Pass the *stable* handler reference.
    onSelect?: (id: string) => void
    // Stops continuous animations (shimmer/ping/pulse/badge) when the user asked to "reduce motion"
    // (prefers-reduced-motion).
    reducedMotion?: boolean
    // The board is frozen on its current frame (`data-iso-paused`): what a timer drives must hold too.
    paused?: boolean
    closesEyesAtRest?: boolean
    // The tile was just placed → plays the landing animation on appearance (fade + slide down).
    justPlaced?: boolean
}

// The gradient is 3 face widths wide and repeats: the band crosses the face 4 times per cycle.
// The 15-width band (5 copies) is painted once, then moved by the compositor.
function ShimmerStrip({ animation, shade }: { animation: string | undefined; shade?: number }) {
    return (
        <div
            className="absolute inset-y-0 left-0"
            style={{
                width: '1500%',
                backgroundImage: shimmerGradient(shade),
                backgroundSize: '20% 100%',
                animation,
                willChange: animation ? 'transform' : undefined,
            }}
        />
    )
}

export const TileBlock = memo(function TileBlock({ tile, selected, hovered, isDragging, dragPosition, worldOffset, ghost, onSelect, reducedMotion, paused, closesEyesAtRest, justPlaced }: TileBlockProps) {
    const t = useKitTranslations()
    const s = tile.style
    const span = tile.span ?? DEFAULT_SPAN
    const AW = span * TILE_W
    const AH = span * TILE_H
    const blockHeight = s.depth ?? BLOCK_HEIGHT
    const buddy = !!s.buddy
    // How far the top face stands above the tile's own box, which is as thick as a flat tile.
    const rise = tileTopLift(s, span) - blockHeight

    const renderPos = dragPosition ?? tile.position
    const pos = isoPosition(renderPos.col, renderPos.row)

    // The ghost borrows the levitation/glow of "selected" and the transparency of the "offline" style.
    const color = ghost ? (ghost.valid ? 'var(--iso-tile-muted)' : '#ef4444') : s.color
    // The two opacities multiply: `style.opacity` is the tile's state (offline), `dimmed` means attention
    // is elsewhere. A dimmed offline tile must stay the faintest of the two, not regain its neighbour's
    // opacity.
    const blockOpacity = ghost ? 0.5 : (s.opacity ?? 1) * (tile.dimmed ? ISO_DIM_OPACITY : 1)
    const ownColorBuddy = buddy && buddyMood(s) !== 'asleep'
    const glow = ghost
        ? ghost.valid
            ? 'rgba(148,163,184,0.55)'
            : 'rgba(239,68,68,0.6)'
        : ownColorBuddy
          ? `color-mix(in srgb, ${buddyColor(tile.id, buddyLook(s))} 60%, transparent)`
          : s.glow ?? 'transparent'
    const glowing = selected || !!ghost
    // A selected buddy stays on the floor and stretches (TileBuddy): only flat blocks lift.
    const lifted = (selected && !buddy) || !!ghost
    const showStripes = s.stripes === true || (s.stripes === 'hover' && (selected || !!hovered)) || !!ghost
    // Highlight, independent of selection: the tile stays on the floor and keeps its colour, only a halo
    // breathes around it. A placement ghost is not a board object.
    const highlighted = !!tile.highlighted && !ghost
    const haloColor = s.haloColor ?? (s.glow && s.glow !== 'transparent' ? s.glow : ISO_HALO_COLOR)

    const anim = (value: string) => (reducedMotion ? undefined : value)
    const interactive = !ghost && tile.selectable !== false
    // Landing on appearance: only for a really freshly placed tile (never the ghost nor during a drag), and
    // off under prefers-reduced-motion. The keyframe drives transform/opacity/filter during the fall then
    // hands back to the base styles (no fill-mode).
    const dropIn = !!justPlaced && !ghost && !isDragging && !reducedMotion
    // A placement ghost has no state to tell: it does not exist yet.
    const status = ghost ? null : s.status ?? null
    const pinnedStatus = status?.pinned ?? null
    // The pings are finite: they replay when the "to handle" count changes, through the rings' key. Store
    // churn re-renders without remounting the node, so the value alone is authoritative.
    const pingCycle = pinnedStatus?.count ?? 0
    const PinnedIcon = pinnedStatus?.icon === 'hand' ? HandIcon : pinnedStatus?.icon === 'warning' ? TriangleAlertIcon : null
    // Counterpart of the TileStatusBubble that IsoGrid puts above the hovered tile.
    const statusBubbleShowing = !ghost && !!hovered && !!s.status
    const badgeTop = buddy ? buddyBadgeTop(s, span, selected && !ghost) : -18
    // A coworker waiting on you can have finished other work too: the hand moves into the results
    // pill instead of hiding it.
    const waitingWithResults = s.badge === 'hand' && !!s.results?.count

    return (
        <div
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? tile.ariaLabel : undefined}
            onKeyDown={
                interactive
                    ? e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              onSelect?.(tile.id)
                          }
                      }
                    : undefined
            }
            data-ink={ghost ? undefined : s.ink}
            className={`iso-tile absolute focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/70 ${ghost ? 'pointer-events-none' : isDragging ? 'pointer-events-auto cursor-grabbing' : 'pointer-events-auto cursor-pointer'}`}
            style={{
                // Horizontally centres the diamond: the anchor (col,row) is the north vertex of the footprint.
                // AW/2 - TILE_W/2 = (span-1)*TILE_W/2. For span=2 ⇒ -TILE_W/2 (agent look unchanged); for span=1 ⇒ 0,
                // otherwise the tile is offset by half a cell and "floats" off the ground.
                left: pos.left + worldOffset.left - (AW - TILE_W) / 2,
                top: pos.top + worldOffset.top - blockHeight,
                width: AW,
                height: AH + blockHeight,
                zIndex: isDragging ? 99998 : tileZ(renderPos.col, renderPos.row, span),
                opacity: blockOpacity,
                transform: isDragging ? 'translateY(-12px) scale(1.05)' : lifted ? 'translateY(-6px)' : undefined,
                transition: isDragging
                    ? 'transform 150ms ease-out, left 150ms cubic-bezier(0.2, 0, 0, 1), top 150ms cubic-bezier(0.2, 0, 0, 1)'
                    : `transform 200ms ease-out, left 150ms ease-out, top 150ms ease-out, opacity ${ISO_DIM_MS}ms ease`,
                filter: glowing ? `drop-shadow(0 0 8px ${glow}) drop-shadow(0 0 16px ${glow})` : undefined,
                // Everything in the shorthand, delay and fill-mode included: mixing `animation` and its longhands makes
                // React complain as soon as the tile loses its `justPlaced` (the shorthand disappears, the longhands
                // stay), and above all the survivor would apply to the next animation.
                //
                // "backwards" is not cosmetic: without it the tile is painted at rest during its whole wait, then jumps
                // 100px higher to fall back. It holds keyframe 0% (invisible, in the air) during the delay and does not
                // outlive the animation, so the base and drag transforms take over afterwards.
                animation: dropIn ? `agent-drop-in 1s linear ${tile.dropDelay ?? 0}ms backwards` : undefined,
                // Read by the buddy and by the hand over its head, so the hand waves as the block hops.
                ['--buddy-act-delay' as string]: buddy ? buddyActDelay(tile.id) : undefined,
            }}
        >
            {highlighted && <TileHalo side="back" width={AW} height={AH} depth={blockHeight + rise} offsetTop={-rise} color={haloColor} phase={hashUnit(tile.id, 11)} reducedMotion={reducedMotion} />}

            {/* Badge (e.g. the hand for "waiting_human"). It fades out on hover: the status bubble takes its place
                and spells out what the pictogram hinted at. The fade is on the wrapper, the blinking stays on the
                inner element: both play on opacity and would fight over the same element. */}
            {s.badge === 'hand' && !waitingWithResults && (
                <div className="absolute left-1/2 -translate-x-1/2 flex items-center justify-center" style={{ top: badgeTop, opacity: statusBubbleShowing ? 0 : 1, transition: `opacity ${BADGE_FADE_MS}ms ease ${statusBubbleShowing ? 0 : BADGE_RETURN_DELAY_MS}ms, top 200ms ease-out` }}>
                    {/* 2.5 iterations: ends exactly on keyframe 50% (opacity 1 = base), so the freeze is invisible and no
                        fill-mode is needed. */}
                    <span className="flex" style={{ animation: anim('agent-waiting-dot 1.5s ease-in-out 2.5') }}>
                        <HandIcon className="buddy-act-hand size-3 text-foreground" />
                    </span>
                </div>
            )}

            {/* "lock" badge: switched-off tile, no animation (nothing is running). */}
            {s.badge === 'lock' && (
                <div className="absolute left-1/2 -translate-x-1/2 flex items-center justify-center" style={{ top: badgeTop, opacity: statusBubbleShowing ? 0 : 1, transition: `opacity ${BADGE_FADE_MS}ms ease ${statusBubbleShowing ? 0 : BADGE_RETURN_DELAY_MS}ms, top 200ms ease-out` }}>
                    <LockIcon className="size-3 text-neutral-400" />
                </div>
            )}

            {(s.countdown || s.results) && (!s.badge || waitingWithResults) && !ghost && (
                <div className="absolute inset-x-0 flex justify-center" style={{ top: badgeTop, transform: 'translateY(-50%)', opacity: statusBubbleShowing ? 0 : 1, transition: `opacity ${BADGE_FADE_MS}ms ease ${statusBubbleShowing ? 0 : BADGE_RETURN_DELAY_MS}ms, top 200ms ease-out` }}>
                    <TileCountdownBadge countdown={waitingWithResults ? undefined : s.countdown} results={s.results} waiting={waitingWithResults} />
                </div>
            )}

            {buddy ? (
                <TileBuddy id={tile.id} style={s} width={AW} height={AH} floorOffset={blockHeight} active={selected || !!hovered} stretched={selected && !ghost} ghost={ghost} reducedMotion={reducedMotion} paused={paused} closesEyesAtRest={closesEyesAtRest} />
            ) : (
                <>
                {/* Top face */}
                <div
                    className="absolute"
                    style={{
                        width: AW,
                        height: AH,
                        top: 0,
                        left: 0,
                        clipPath: DIAMOND,
                        backgroundColor: color,
                        overflow: 'hidden',
                    }}
                >
                    {s.shimmer && <ShimmerStrip animation={anim('agent-shimmer 4s ease-in-out infinite')} />}
                    {s.sheen && !ghost && <div className="absolute inset-0 pointer-events-none" style={{ background: 'var(--iso-tile-sheen)' }} />}
                    <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                            background: STRIPE_GRADIENT,
                            opacity: showStripes ? 1 : 0,
                            transition: 'opacity 200ms ease',
                        }}
                    />
                </div>

                {/* Left face */}
                <div
                    className="absolute"
                    style={{
                        width: AW / 2,
                        height: blockHeight,
                        top: AH / 2,
                        left: 0,
                        transform: 'skewY(26.565deg)',
                        transformOrigin: 'top left',
                        backgroundColor: shaded(color, SIDE_SHADE.left),
                        isolation: 'isolate',
                        overflow: 'hidden',
                    }}
                >
                    {s.shimmer && <ShimmerStrip animation={anim('agent-shimmer 4s ease-in-out infinite 0.5s')} shade={SIDE_SHADE.left} />}
                </div>

                {/* Right face */}
                <div
                    className="absolute"
                    style={{
                        width: AW / 2,
                        height: blockHeight,
                        top: AH / 2,
                        left: AW / 2,
                        transform: 'skewY(-26.565deg)',
                        transformOrigin: 'top right',
                        backgroundColor: shaded(color, SIDE_SHADE.right),
                        isolation: 'isolate',
                        overflow: 'hidden',
                    }}
                >
                    {s.shimmer && <ShimmerStrip animation={anim('agent-shimmer 4s ease-in-out infinite 1s')} shade={SIDE_SHADE.right} />}
                </div>

                {/* Edge wireframe */}
                <svg className="absolute pointer-events-none" style={{ top: 0, left: 0, width: AW, height: AH + blockHeight }} viewBox={`0 0 ${AW} ${AH + blockHeight}`} fill="none">
                    <polygon points={`${AW / 2},0 ${AW},${AH / 2} ${AW / 2},${AH} 0,${AH / 2}`} stroke="rgb(var(--iso-tile-ink) / 0.2)" strokeWidth="1" />
                    <line x1={0} y1={AH / 2} x2={0} y2={AH / 2 + blockHeight} stroke="rgb(var(--iso-tile-ink) / 0.15)" strokeWidth="1" />
                    <line x1={AW / 2} y1={AH} x2={AW / 2} y2={AH + blockHeight} stroke="rgb(var(--iso-tile-ink) / 0.15)" strokeWidth="1" />
                    <line x1={AW} y1={AH / 2} x2={AW} y2={AH / 2 + blockHeight} stroke="rgb(var(--iso-tile-ink) / 0.15)" strokeWidth="1" />
                    <line x1={0} y1={AH / 2 + blockHeight} x2={AW / 2} y2={AH + blockHeight} stroke="rgb(var(--iso-tile-ink) / 0.15)" strokeWidth="1" />
                    <line x1={AW / 2} y1={AH + blockHeight} x2={AW} y2={AH / 2 + blockHeight} stroke="rgb(var(--iso-tile-ink) / 0.15)" strokeWidth="1" />
                </svg>

                {/* Logo lying on the iso top face: rotateX(60deg) tips the image into the top plane (vertical
                    foreshortening cos(60°)=0.5, i.e. the 2:1 ratio), rotateZ(-45deg) orients it along the diamond's
                    edges (base pointing right). The logo "rests" on the surface instead of standing as a billboard. */}
                {s.image != null && (
                    <div className="absolute left-0 top-0 flex items-center justify-center pointer-events-none select-none" style={{ width: AW, height: AH }}>
                        <img
                            src={s.image}
                            alt=""
                            draggable={false}
                            style={{
                                width: AW * 0.38,
                                height: AW * 0.38,
                                objectFit: 'contain',
                                transform: 'rotateX(60deg) rotateZ(-45deg)',
                                filter: s.imageFilter,
                            }}
                        />
                    </div>
                )}

                {/* Label centred on the top face (rendered after the faces to stay above them), with a status line
                    for statuses that must be readable without hovering. */}
                {(s.label != null || pinnedStatus) && (
                    <div className="absolute left-0 top-0 flex flex-col items-center justify-center pointer-events-none select-none" style={{ width: AW, height: AH }}>
                        {s.label != null && (
                            <span
                                className="text-[8px] font-normal tracking-tight whitespace-nowrap"
                                style={{ color: 'rgb(var(--iso-tile-ink) / 0.85)', filter: 'drop-shadow(0 1px 1.5px rgb(var(--iso-tile-ink-shadow) / 0.85))' }}
                            >
                                {s.label}
                            </span>
                        )}
                        {pinnedStatus && status && (
                            // The Badge's `soft` background is only a 12% tint, invisible on an already coloured face; `media`
                            // brings white ink, but its 60% black sits on the tile like a second object. We keep the ink and
                            // bring the background down to a veil: what draws the pill is the tone's ring.
                            <Badge tone={status.tone} size="xs" fill="media" animated={false} className="mt-px gap-0.5 bg-black/20 px-1.5 py-px text-[7px]">
                                {pinnedStatus.spinner && (
                                    <span
                                        className="size-[5px] shrink-0 rounded-full border border-current border-t-transparent"
                                        style={{ animation: anim('iso-status-spin 0.8s linear infinite') }}
                                    />
                                )}
                                {PinnedIcon && <PinnedIcon className="size-[8px] shrink-0" />}
                                {pinnedStatus.count != null && <span className="tabular-nums">{pinnedStatus.count}</span>}
                                {tileStatusLabel(pinnedStatus, t)}
                            </Badge>
                        )}
                    </div>
                )}
                </>
            )}

            {/* Error pulse overlay */}
            {s.errorPulse && !buddy && (
                <div
                    className="absolute"
                    style={{
                        width: AW,
                        height: AH,
                        top: 0,
                        left: 0,
                        clipPath: DIAMOND,
                        backgroundColor: 'rgba(239, 68, 68, 0.3)',
                        // 4.5 iterations: ends on keyframe 50% (opacity 0.5), which `forwards` holds; without it, back to the
                        // base opacity 1, stronger than any animated frame.
                        animation: anim('agent-error-pulse 0.8s ease-in-out 4.5 forwards'),
                        pointerEvents: 'none',
                    }}
                />
            )}

            {/* Ping rings. `both` is not cosmetic: the keyframe ends at opacity 0 but the base is 1, so without
                forwards the ring would reappear as a permanent outline, and backwards holds 0% during the second
                ring's delay. Canonical "duration, delay" order so the iteration count parses unambiguously. */}
            {s.pingRings && !buddy && (
                <>
                    <div
                        key={`ping-a-${pingCycle}`}
                        className="absolute pointer-events-none"
                        style={{
                            width: AW + 8,
                            height: AH + 4,
                            top: -2 - rise,
                            left: -4,
                            clipPath: DIAMOND,
                            border: '1.5px solid rgba(6, 182, 212, 0.5)',
                            animation: anim('agent-ping 2s cubic-bezier(0, 0, 0.2, 1) 3 both'),
                        }}
                    />
                    <div
                        key={`ping-b-${pingCycle}`}
                        className="absolute pointer-events-none"
                        style={{
                            width: AW + 8,
                            height: AH + 4,
                            top: -2 - rise,
                            left: -4,
                            clipPath: DIAMOND,
                            border: '1.5px solid rgba(6, 182, 212, 0.5)',
                            animation: anim('agent-ping 2s cubic-bezier(0, 0, 0.2, 1) 0.6s 3 both'),
                        }}
                    />
                </>
            )}

            {/* The two front boards, painted last: they stand between the eye and the tile, so putting them under
                the block is the same as not putting them at all. */}
            {highlighted && <TileHalo side="front" width={AW} height={AH} depth={blockHeight + rise} offsetTop={-rise} color={haloColor} phase={hashUnit(tile.id, 11)} reducedMotion={reducedMotion} />}
        </div>
    )
})
