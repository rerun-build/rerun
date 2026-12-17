'use client'

import { useId, type CSSProperties, type ReactNode } from 'react'
import { cn } from '../../../cn'
import { useFestive } from '../../../festive/festive'
import { CoworkerPortrait } from '../../../inbox/CoworkerPortrait'
import { useCoworkerPortraits } from '../../../inbox/coworker-portraits'
import { useBuddyBlinks } from '../../hooks/useBuddyBlinks'
import { usePrefersReducedMotion } from '../../../motion'
import { hashUnit } from '../../iso'
import type { BuddyEyes, BuddyLook } from '../../types'
import { BUDDY_GEOMETRY, BuddyArt } from './BuddyArt'
import { buddyEyes, type BuddyMood } from './buddy-look'
import { useBuddyLookOf } from './buddy-looks'
import type { BoxGeometry } from './RoundedBox'

// An agent's buddy away from the board: the same block, colour and eyes as on it, the ones its
// coworker was given or else the ones its id hashes to.

// Below this width the board's block is too squat for its face to read: the buddy stands taller,
// its face is painted flat and larger, and it loses its mouth.
const SMALL_BELOW = 40
const SMALL_GEOMETRY: BoxGeometry = { ...BUDDY_GEOMETRY, depth: 30 }
const SMALL_FACE_SCALE = 1.6
// Smaller, its sticker would be a speck of two or three pixels.
const STICKER_MIN_SIZE = 18
// Eyes whose thin strokes do not survive a few pixels are drawn as their closest solid shape.
const SMALL_EYES: Partial<Record<BuddyEyes, BuddyEyes>> = { glasses: 'round', shades: 'visor', line: 'pill', dot: 'round' }
function smallLook(agentId: string, look: BuddyLook): BuddyLook {
    const eyes = buddyEyes(agentId, look)
    return { ...look, mouth: 'none', eyes: SMALL_EYES[eyes] ?? eyes }
}

const MARGIN = 2
const MOTION: Partial<Record<BuddyMood, 'bob' | 'shudder'>> = { working: 'bob', error: 'shudder' }
const MIRRORED: CSSProperties = { transform: 'scaleX(-1)', willChange: 'transform' }

type AgentBuddyProps = {
    agentId: string
    // Drawn instead of the look its coworker wears: a picker previewing a choice, a coworker not
    // created yet.
    look?: BuddyLook
    mood?: BuddyMood
    // Width in pixels of the square the block is centred in.
    size: number
    // False holds it still, blink included: a long list of buddies should not twinkle.
    animated?: boolean
    // Gives it a blink and a wandering gaze, for a buddy standing alone as an illustration. Off on
    // a board, where every tile would glance at once.
    alive?: boolean
    // The side its face is turned to. A buddy looks at what it stands next to: right when its text
    // follows it, left (the board's pose) when it stands alone.
    facing?: 'left' | 'right'
    // Its mood follows the coworker's runs: at rest its eyes close, and they open when a run starts.
    // Left out for a buddy whose mood is not its coworker's live state.
    closesEyesAtRest?: boolean
    // Sits on the bottom corner its face is turned away from.
    badge?: ReactNode
    // Its initials in a white label workspace, for a coworker its workspace does not list (a template's).
    name?: string
    className?: string
}

// In a white label workspace a coworker wears its picture or its initials, never Rerun's buddy.
export function AgentBuddy(props: AgentBuddyProps) {
    const portraits = useCoworkerPortraits()
    if (!portraits) return <BuddyFigure {...props} />
    const known = portraits.coworkers.get(props.agentId)
    return <CoworkerPortrait name={known?.name ?? props.name ?? ''} imageUrl={known?.imageUrl} mood={props.mood} size={props.size} animated={props.animated} badge={props.badge} className={props.className} />
}

function BuddyFigure({ agentId, look: shownLook, mood = 'idle', size, animated = true, alive = false, facing = 'left', closesEyesAtRest = false, badge, className }: AgentBuddyProps) {
    const worn = useBuddyLookOf(agentId)
    const look = shownLook ?? worn
    // The hat would cover the sticker printed on the top.
    const santaHat = useFestive() && !look.sticker
    const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
    const reducedMotion = usePrefersReducedMotion()
    useBuddyBlinks()
    const small = size < SMALL_BELOW
    const geometry = small ? SMALL_GEOMETRY : BUDDY_GEOMETRY
    const moving = animated && !reducedMotion

    const side = geometry.halfW * 2 + MARGIN * 2
    const blockCentreY = geometry.base.y - geometry.depth / 2
    const viewBox = `${geometry.base.x - side / 2} ${blockCentreY - side / 2} ${side} ${side}`

    return (
        <span
            aria-hidden
            data-buddy-motion={moving ? MOTION[mood] : undefined}
            data-buddy-alive={moving && alive ? '' : undefined}
            data-buddy-still={moving ? undefined : ''}
            className={cn('relative inline-flex shrink-0', className)}
            style={
                {
                    width: size,
                    height: size,
                    '--iso-buddy-body': 'var(--iso-buddy-mascot-body)',
                    '--buddy-depth': geometry.depth,
                    '--buddy-delay': `${(-hashUnit(agentId, 7) * 4).toFixed(2)}s`,
                    '--buddy-blink-delay': `${(-hashUnit(agentId, 9) * 4.6).toFixed(2)}s`,
                    filter: mood === 'asleep' ? 'saturate(0.2) brightness(0.75)' : undefined,
                } as CSSProperties
            }
        >
            {/* Chrome paints a material's lighting filters black in an SVG it mirrors while painting: on a layer of
                its own, the buddy is painted facing left and the compositor mirrors it. */}
            <svg viewBox={viewBox} width="100%" height="100%" style={{ overflow: 'visible', ...(facing === 'right' && MIRRORED) }}>
                <BuddyArt uid={uid} id={agentId} mood={mood} look={small ? smallLook(agentId, look) : look} geometry={geometry} lit={!small} faceScale={small ? SMALL_FACE_SCALE : 1} detail={size / side} closesEyesAtRest={closesEyesAtRest} sticker={size >= STICKER_MIN_SIZE ? look.sticker : undefined} stickerMirrored={facing === 'right'} santaHat={santaHat} />
            </svg>
            {badge && <span className={cn('absolute -bottom-1 flex', facing === 'right' ? '-left-1' : '-right-1')}>{badge}</span>}
        </span>
    )
}
