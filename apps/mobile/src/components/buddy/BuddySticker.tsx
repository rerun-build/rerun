import { G, Image, SvgXml, Text } from 'react-native-svg'

import type { BoxGeometry } from './geometry'
import type { BuddySticker as Sticker } from './look'
import { svgTransform } from './wall-motion'

// Ported from packages/ui/src/iso-grid/components/buddy/BuddySticker.tsx: the share of the top it
// covers, and how much of that an icon or an emoji fills.
export const STICKER_SHARE = 0.86
const ICON_SHARE = 0.84
const EMOJI_SHARE = 0.86
const ICON_OPACITY = 0.92
const COLOUR_OPACITY = 0.9

// The top's plane maps the face to a square of side halfW, the sticker's bottom along the front-left
// edge, the one above the eyes.
function topPlane({ base, halfW, halfH, depth }: BoxGeometry) {
    return svgTransform([1, -halfH / halfW, 1, halfH / halfW, base.x - halfW, base.y - depth])
}

// The icon is a white line, and SvgXml does not resolve currentColor: it is written in. Both packs draw
// their line at 1/12 of their view box: a buddy a few points wide gets it doubled.
function inked(svg: string, bold: boolean) {
    const white = svg.replaceAll('currentColor', '#ffffff')
    return bold ? white.replace(/stroke-width="([\d.]+)"/g, (_, width: string) => `stroke-width="${Number(width) * 2}"`) : white
}

type StickerInkProps = {
    sticker: Sticker
    // The side of the square the sticker is printed in, centred on the origin.
    side: number
    // A buddy a few points wide: an icon's line is drawn thicker so it does not fade to a speck.
    bold: boolean
}

// What a sticker prints, upright in a square centred on the origin: the plane it lies on is the caller's.
export function StickerInk({ sticker, side, bold }: StickerInkProps) {
    if (sticker.kind === 'icon') {
        const size = side * ICON_SHARE
        // A nested drawing ignores its own x and y: the group around it places it.
        return (
            <G transform={`translate(${-size / 2} ${-size / 2})`}>
                <SvgXml xml={inked(sticker.svg, bold)} width={size} height={size} opacity={ICON_OPACITY} />
            </G>
        )
    }
    if (sticker.kind === 'emoji')
        return (
            <Text x={0} y={0} fontSize={side * EMOJI_SHARE} textAnchor="middle" alignmentBaseline="central" opacity={COLOUR_OPACITY}>
                {sticker.emoji}
            </Text>
        )
    return <Image href={sticker.src} x={-side / 2} y={-side / 2} width={side} height={side} preserveAspectRatio="xMidYMid meet" opacity={COLOUR_OPACITY} />
}

type BuddyStickerProps = {
    sticker: Sticker
    geometry: BoxGeometry
    // The buddy is drawn flipped to face right: the sticker flips back in its own frame, so it reads
    // the right way and its bottom still runs along the edge above the eyes.
    mirrored: boolean
    bold: boolean
}

export function BuddySticker({ sticker, geometry, mirrored, bold }: BuddyStickerProps) {
    const centre = geometry.halfW / 2
    return (
        <G transform={topPlane(geometry)}>
            <G transform={`translate(${centre} ${centre}) rotate(90)${mirrored ? ' scale(-1 1)' : ''}`}>
                <StickerInk sticker={sticker} side={(geometry.halfW * STICKER_SHARE) / Math.SQRT2} bold={bold} />
            </G>
        </G>
    )
}
