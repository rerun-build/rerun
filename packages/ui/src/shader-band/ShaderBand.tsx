'use client'

import { GrainGradient } from '@paper-design/shaders-react'
import { mixHex } from '@rerun/contracts'
import { useInView } from 'motion/react'
import { useRef } from 'react'

import { cn } from '../cn'
import { usePrefersReducedMotion } from '../motion'
import { useDrawsWebGl } from './use-draws-webgl'

// A band is a few hundred pixels: a shader needs no more than the screen's own density.
const MAX_PIXELS = 1280 * 720

// The band melts into the surface over its lower half rather than stopping on a line.
const FADE_MASK = 'linear-gradient(to bottom, #000 45%, transparent)'

// The brand's indigo, the same in both themes. In hex because a shader reads no CSS variable: the
// first colour is the back, the second the flat fill where there is no WebGL.
export const BRAND_BAND_COLORS = ['#24188f', '#4d34f7', '#a99dff', '#7a68ff']

// The same indigo, deeper and without its light tints: for a band that carries a form, where white
// fields and white text sit right on the grain.
export const DEEP_BAND_COLORS = ['#160d63', '#3220c8', '#4d34f7', '#2a1aa6']

// A colour card's ink, the back of its grain: the card darkens toward it.
const CARD_INK = '#0b0b10'

/** The grain of a colour card (`look="card"`) from its one colour (hex): deep at the back, the colour and a lit shade drifting through it. */
export const cardBandColors = (color: string) => [mixHex(color, CARD_INK, 0.3), color, mixHex(color, '#ffffff', 0.26), mixHex(color, CARD_INK, 0.15)]

const tint = (color: string, share: number, toward = '#ffffff') => `color-mix(in oklab, ${color} ${share}%, ${toward})`

/**
 * A colour card's own paint, under its grain and in its place without WebGL: a shade deeper than the colour, so
 * white words keep their contrast, lit from the top right and shaded toward the bottom left.
 */
export const cardBandPaint = (color: string) =>
    `radial-gradient(70% 80% at 100% 0%, ${tint(color, 62)} 0%, transparent 62%), radial-gradient(60% 70% at 0% 100%, ${tint(color, 70, CARD_INK)} 0%, transparent 70%), linear-gradient(150deg, ${tint(color, 90, CARD_INK)}, ${tint(color, 80, CARD_INK)})`

// `band`: the waves at the top of a hero or a dialog, on a flat fill. `card`: a softer grain from the corners
// over a whole colour card, whose own paint (`cardBandPaint`) shows where there is no WebGL.
const LOOKS = {
    band: { shape: 'wave', softness: 0.8, noise: null, intensity: null, speed: 0.6, flat: true },
    card: { shape: 'corners', softness: 1, noise: 0.12, intensity: 0.18, speed: 0.5, flat: false },
} as const

const CAPTURABLE_CONTEXT: WebGLContextAttributes = { preserveDrawingBuffer: true }

// How much grain shows over the colours: `full` for a hero, `light` for a small surface such as a button.
const GRAIN = {
    full: { noise: 0.25, intensity: 0.35 },
    light: { noise: 0.1, intensity: 0.2 },
} as const

type ShaderBandProps = {
    // Back colour first, then the colours the grain moves through (hex).
    colors: string[]
    fade?: boolean
    grain?: keyof typeof GRAIN
    look?: keyof typeof LOOKS
    // A picture captured once (an email's head) stands still whatever the reader's setting.
    still?: boolean
    // Saved as a picture from the page (the card of the year): the grain stays in the canvas between
    // frames, so the capture reads it instead of an empty buffer.
    capturable?: boolean
    className?: string
}

// The colourful animated grain behind the top of a hero, a dialog or a card (RER-1281). It stands
// still for reduced motion and keeps a flat colour where there is no WebGL. Its parent is `relative`.
// The grain is drawn only near the screen: a browser keeps about 16 WebGL contexts, and a page of
// bands (the Vault's categories) holds more than that.
export function ShaderBand({ colors, fade = true, grain = 'full', look: lookName = 'band', still: alwaysStill = false, capturable = false, className }: ShaderBandProps) {
    const look = LOOKS[lookName]
    const still = usePrefersReducedMotion() || alwaysStill
    const ref = useRef<HTMLDivElement>(null)
    const near = useInView(ref, { margin: '200px' })
    const drawn = useDrawsWebGl() && near
    const mask = fade ? { maskImage: FADE_MASK, WebkitMaskImage: FADE_MASK } : undefined

    return (
        <div ref={ref} aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)} style={mask}>
            {look.flat && <div className="absolute inset-0" style={{ backgroundColor: colors[1] }} />}
            {drawn && (
                <GrainGradient
                    className="absolute inset-0"
                    minPixelRatio={1}
                    maxPixelCount={MAX_PIXELS}
                    colorBack={colors[0]}
                    colors={colors.slice(1)}
                    shape={look.shape}
                    softness={look.softness}
                    intensity={look.intensity ?? GRAIN[grain].intensity}
                    noise={look.noise ?? GRAIN[grain].noise}
                    speed={still ? 0 : look.speed}
                    webGlContextAttributes={capturable ? CAPTURABLE_CONTEXT : undefined}
                />
            )}
        </div>
    )
}
