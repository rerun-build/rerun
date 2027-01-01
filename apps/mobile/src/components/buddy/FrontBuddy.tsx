import type { CoworkerAct } from '@rerun/contracts'
import { useId, type Ref } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { useReducedMotion } from 'react-native-reanimated'
import Svg, { ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg'

import { useFestive } from '@/components/festive/festive'
import { SantaHat } from '@/components/festive/SantaHat'
import type { Matrix } from '@/components/orb/orb-motion'
import { useTheme } from '@/theme/theme'

import { actingOf, moodOfAct, useTrack } from './acting'
import { BuddyLids, type LayerFrame } from './AgentBuddy'
import { BUDDY_FACE_CENTER, BuddyFace, buddyBlinks, buddyEyeLine, type FacePart } from './BuddyFace'
import { StickerInk, STICKER_SHARE } from './BuddySticker'
import { BuddyTool } from './BuddyTool'
import { BUDDY_GEOMETRY } from './geometry'
import { buddyColor, buddyEyes, buddyMaterial, buddyMouth, CHROME_LIT, chromeTone, hashUnit, MATERIAL_RADIUS, MATERIAL_SIDE, shade, type BuddyLook, type BuddyMood } from './look'
import { useBuddyLookOf } from './looks'
import { ChromeTopDefs, Fibres, fibresOf, KnitDefs } from './material'
import { BLINK_SECONDS } from './motion'
import { svgTransform } from './wall-motion'

// Ported from packages/ui/src/iso-grid/components/buddy/FrontBuddy.tsx: the buddy turned to face you,
// framed on its block. Its face wall is the iso wall drawn square to the viewer and 1.75 times larger,
// its top seen from a little above. It keeps its own colour whatever its coworker is doing: only its
// eyes say it. The materials are the phone's (see material.tsx): no filter, fibres laid as a picture.
const SCALE = 1.75
const WALL_W = BUDDY_GEOMETRY.halfW * SCALE
const WALL_H = BUDDY_GEOMETRY.depth * SCALE
const TOP_DEPTH = 34
const BACK_W = WALL_W * 0.8
const CX = 50
const TOP_Y = 38
const WALL_Y = TOP_Y + TOP_DEPTH
const LEFT = CX - WALL_W / 2
const RIGHT = CX + WALL_W / 2
// The square of the block alone, as wide as it and centred on its height.
const VIEW = { x: LEFT, y: TOP_Y - (WALL_W - (WALL_Y + WALL_H - TOP_Y)) / 2, w: WALL_W, h: WALL_W }
const VIEW_BOX = `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`
const VIEW_CENTRE = { x: VIEW.x + VIEW.w / 2, y: VIEW.y + VIEW.h / 2 }
// The point of the square its feet stand on, which its body leans and squashes from.
const FEET = `${(((WALL_Y + WALL_H - VIEW.y) / VIEW.h) * 100).toFixed(1)}%`
const FACE: Matrix = [SCALE, 0, 0, SCALE, CX - BUDDY_FACE_CENTER * SCALE, WALL_Y]
// The sticker lies on the top seen from above, as wide a share of it as on the board, foreshortened.
const TOP_W = (BACK_W + WALL_W) / 2
const STICKER_SIDE = (TOP_W * STICKER_SHARE) / Math.SQRT2
const STICKER_AT = `translate(${CX} ${TOP_Y + TOP_DEPTH * 0.52}) scale(1 ${(TOP_DEPTH / TOP_W).toFixed(3)})`
const STICKER_MIN_SIZE = 18
const SMALL_BELOW = 40
// The Santa hat stands above the block: the drawing grows upward to hold it, the block keeping its square.
const HAT_ROOM = 18

function roundedPolygon(points: { x: number; y: number }[], radius: number) {
    const fmt = (p: { x: number; y: number }) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`
    const toward = (from: { x: number; y: number }, to: { x: number; y: number }) => {
        const t = Math.min(0.5, radius / Math.hypot(to.x - from.x, to.y - from.y))
        return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
    }
    return `${points.map((corner, i) => `${i ? ' L' : 'M'}${fmt(toward(corner, points[(i + points.length - 1) % points.length]))} Q${fmt(corner)} ${fmt(toward(corner, points[(i + 1) % points.length]))}`).join('')} Z`
}

type FrontBuddyProps = {
    agentId: string
    mood?: BuddyMood
    // Width in points of the square the block fills.
    size: number
    // False holds it still, blink included.
    animated?: boolean
    // A look being tried on, in place of the one its coworker wears.
    look?: BuddyLook
    // What it is doing, played with its gaze, its body and what it holds. Its mood is then left aside.
    act?: CoworkerAct
    // How far ahead it is in each of its acts, 0 to 1: the same coworker drawn twice never plays in unison.
    phase?: number
    style?: StyleProp<ViewStyle>
    // The block's Svg, for a picture of it (the watch's faces): drawn still, it holds the whole face.
    svgRef?: Ref<Svg>
}

export function FrontBuddy({ agentId, mood: shownMood = 'idle', size, animated = true, look: tried, act, phase = 0, style, svgRef }: FrontBuddyProps) {
    const mood = act ? moodOfAct(act) : shownMood
    const acting = actingOf(act)
    const gaze = useTrack(acting.gaze, size, { phase, mirrored: true })
    const figure = useTrack(acting.figure, size, { phase })
    const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
    const theme = useTheme()
    const reducedMotion = useReducedMotion()
    const dressed = useFestive()
    const given = useBuddyLookOf(agentId)
    const look = tried ?? given
    const material = buddyMaterial(look)
    const classic = material === 'classic'
    const glass = material === 'glass'
    const chrome = material === 'chrome'
    const fur = material === 'fluffy'
    const identity = buddyColor(agentId, look)
    const body = classic ? theme.buddyBody : identity
    const top = shade(identity, classic ? -0.12 : 0.06)
    const radius = (MATERIAL_RADIUS[material] ?? 9) * 0.7
    const fibres = fibresOf(material, size / VIEW.w)

    const topShape = roundedPolygon(
        [
            { x: CX - BACK_W / 2, y: TOP_Y },
            { x: CX + BACK_W / 2, y: TOP_Y },
            { x: RIGHT, y: WALL_Y },
            { x: LEFT, y: WALL_Y },
        ],
        radius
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
        radius
    )
    const [lit, fold] = MATERIAL_SIDE[material]
    const wallLight = fur ? 0.08 : lit[1]
    const wallShade = fur ? -0.28 : fold[1] - 0.1
    const wallFill = { x: LEFT - 2, y: WALL_Y - 2, width: WALL_W + 4, height: WALL_H + 4 }

    const eyes = buddyEyes(agentId, look)
    const mouth = buddyMouth(agentId, look)
    const blinks = animated && !reducedMotion && mood !== 'asleep' && buddyBlinks(eyes, mood)
    const face = (part: FacePart) => <BuddyFace uid={uid} eyes={eyes} mouth={mouth} mood={mood} depth={BUDDY_GEOMETRY.depth} light={shade(identity, 0.35)} lit tint={identity} part={part} />
    const frame: LayerFrame = { viewBox: VIEW_BOX, unit: size / VIEW.w, centre: VIEW_CENTRE }
    const hat = dressed && !look.sticker
    const room = hat ? HAT_ROOM : 0

    const faceOnWall = <G transform={svgTransform(FACE)}>{face(blinks ? 'still' : 'all')}</G>
    const lids = blinks && (
        <BuddyLids {...frame} drawn={FACE} eyeLine={buddyEyeLine({ mouth, mood, depth: BUDDY_GEOMETRY.depth })} blinkOffset={(hashUnit(agentId, 9) + phase) * BLINK_SECONDS}>
            {face('blinking')}
        </BuddyLids>
    )
    const block = (
        <Svg ref={svgRef} viewBox={`${VIEW.x} ${VIEW.y - room} ${VIEW.w} ${VIEW.h + room}`} width={size} height={(size * (VIEW.h + room)) / VIEW.w} style={{ position: 'absolute', top: (-size * room) / VIEW.w, left: 0 }}>
            <Defs>
                <LinearGradient id={`${uid}-wall`} x1="0" y1={WALL_Y} x2="0" y2={WALL_Y + WALL_H} gradientUnits="userSpaceOnUse">
                    {chrome ? CHROME_LIT.map(([offset, darkness]) => <Stop key={offset} offset={offset} stopColor={chromeTone({ color: identity, share: 0.2 }, darkness)} />) : [<Stop key="lit" offset="0" stopColor={shade(body, wallLight)} />, <Stop key="shade" offset="1" stopColor={shade(body, wallShade)} />]}
                </LinearGradient>
                <LinearGradient id={`${uid}-wall-sides`} x1={LEFT} x2={RIGHT} y1="0" y2="0" gradientUnits="userSpaceOnUse">
                    <Stop offset="0" stopColor="#000" stopOpacity={0.22} />
                    <Stop offset="0.12" stopColor="#000" stopOpacity={0} />
                    <Stop offset="0.88" stopColor="#000" stopOpacity={0} />
                    <Stop offset="1" stopColor="#000" stopOpacity={0.3} />
                </LinearGradient>
                <RadialGradient id={`${uid}-shadow`} cx="50%" cy="50%" r="50%">
                    <Stop offset="0" stopColor="#000" stopOpacity={fur ? 0.16 : 0.22} />
                    <Stop offset="1" stopColor="#000" stopOpacity={0} />
                </RadialGradient>
                {!chrome && (
                    <RadialGradient id={`${uid}-top`} cx="42%" cy="40%" r="75%">
                        <Stop offset="0" stopColor={shade(top, glass ? 0.5 : fur ? 0.3 : 0.12)} />
                        <Stop offset="1" stopColor={shade(top, glass ? 0.1 : fur ? 0.04 : -0.04)} />
                    </RadialGradient>
                )}
                <ClipPath id={`${uid}-body`}>
                    <Path d={silhouette} />
                </ClipPath>
                <ClipPath id={`${uid}-top-clip`}>
                    <Path d={topShape} />
                </ClipPath>
            </Defs>
            {chrome && <ChromeTopDefs uid={uid} tint={{ color: identity, share: 0.2 }} />}
            {material === 'knit' && <KnitDefs uid={uid} color={body} />}

            {/* Inside the view: a native Svg draws nothing past its bounds, the web's shadow spills over them. */}
            <Ellipse cx={CX} cy={WALL_Y + WALL_H + 1.5} rx={WALL_W * 0.52} ry={3} fill={`url(#${uid}-shadow)`} />

            <G clipPath={`url(#${uid}-body)`}>
                <Rect {...wallFill} fill={`url(#${uid}-wall)`} fillOpacity={glass ? 0.62 : 1} />
                {!chrome && <Rect {...wallFill} fill={`url(#${uid}-wall-sides)`} />}
                {material === 'knit' && <Rect {...wallFill} fill={`url(#${uid}-knit)`} />}
            </G>
            <Path d={topShape} fill={`url(#${uid}-top)`} fillOpacity={glass ? 0.72 : 1} />
            {material === 'knit' && <Path d={topShape} fill={`url(#${uid}-knit)`} />}
            {classic && <Path d={topShape} fill="none" stroke="#fff" strokeOpacity={0.2} strokeWidth={0.7} />}
            {chrome && <Path d={topShape} fill="none" stroke="#fff" strokeOpacity={0.9} strokeWidth={0.55} />}
            {glass && <Ellipse cx={CX - 12} cy={TOP_Y + 9} rx={14} ry={2.6} fill="#fff" fillOpacity={0.5} />}
            {fibres && (
                <G clipPath={`url(#${uid}-body)`}>
                    <Fibres source={fibres} />
                </G>
            )}

            {!act && <G clipPath={`url(#${uid}-body)`}>{faceOnWall}</G>}

            {look.sticker && size >= STICKER_MIN_SIZE && (
                <G clipPath={`url(#${uid}-top-clip)`}>
                    <G transform={STICKER_AT}>
                        <StickerInk sticker={look.sticker} side={STICKER_SIDE} bold={size < SMALL_BELOW} />
                    </G>
                </G>
            )}
            {hat && <SantaHat uid={uid} fit={{ cx: CX, cy: TOP_Y + TOP_DEPTH * 0.55, rx: BACK_W * 0.48, ry: TOP_DEPTH * 0.32, height: 36 }} lit />}
        </Svg>
    )

    return (
        <View pointerEvents="none" style={[{ width: size, height: size }, style]}>
            {act ? (
                <>
                    <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: ['50%', FEET, 0] }, figure]}>
                        {block}
                        <Animated.View style={[StyleSheet.absoluteFill, gaze]}>
                            <Svg viewBox={VIEW_BOX} width={size} height={size}>
                                {faceOnWall}
                            </Svg>
                            {lids}
                        </Animated.View>
                    </Animated.View>
                    <BuddyTool act={act} size={size} phase={phase} />
                </>
            ) : (
                <>
                    {block}
                    {lids}
                </>
            )}
        </View>
    )
}
