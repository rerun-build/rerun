'use client'

import { GrainGradient } from '@paper-design/shaders-react'
import { brandBandColors, isWhiteLabel } from '@rerun/contracts'
import { Appear, usePrefersReducedMotion } from '@rerun/ui/motion'
import { useInView } from 'motion/react'
import { useRef, type CSSProperties, type ReactNode } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { useDrawsWebGl } from '@/hooks/useDrawsWebGl'
import { cn } from '@/lib/utils'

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
export function ShaderBand({ colors, fade = true, grain = 'full', still: alwaysStill = false, capturable = false, className }: ShaderBandProps) {
    const still = usePrefersReducedMotion() || alwaysStill
    const ref = useRef<HTMLDivElement>(null)
    const near = useInView(ref, { margin: '200px' })
    const drawn = useDrawsWebGl() && near
    const mask = fade ? { maskImage: FADE_MASK, WebkitMaskImage: FADE_MASK } : undefined

    return (
        <div ref={ref} aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)} style={mask}>
            <div className="absolute inset-0" style={{ backgroundColor: colors[1] }} />
            {drawn && (
                <GrainGradient
                    className="absolute inset-0"
                    minPixelRatio={1}
                    maxPixelCount={MAX_PIXELS}
                    colorBack={colors[0]}
                    colors={colors.slice(1)}
                    shape="wave"
                    softness={0.8}
                    intensity={GRAIN[grain].intensity}
                    noise={GRAIN[grain].noise}
                    speed={still ? 0 : 0.6}
                    webGlContextAttributes={capturable ? CAPTURABLE_CONTEXT : undefined}
                />
            )}
        </div>
    )
}

// A field laid on a deep band: white with the band's ink, in both themes. A button takes `variant="band"`.
export const ON_DEEP_BAND = 'bg-white text-deep-band hover:bg-white/90 dark:bg-white dark:text-deep-band dark:hover:bg-white/90'

// The band that carries a form or a figure (the invitation of Members, the plan of Billing): the deep
// grain, its glow under it, white on top. An organization's band is made of its own colour, and so is the
// ink of what is laid on it.
export function DeepBand({ className, children }: { className?: string; children: ReactNode }) {
    const brand = useBrand()
    const colors = isWhiteLabel(brand) ? brandBandColors(brand.color) : DEEP_BAND_COLORS
    const ink = isWhiteLabel(brand) ? ({ '--deep-band': colors[0], '--deep-band-glow': colors[1] } as CSSProperties) : undefined
    return (
        <div className="contents" style={ink}>
            <Appear preset="rise" className={cn('relative isolate overflow-hidden rounded-2xl text-white shadow-[0_24px_48px_-28px_var(--deep-band-glow)]', className)}>
                <ShaderBand colors={colors} fade={false} />
                {children}
            </Appear>
        </div>
    )
}
