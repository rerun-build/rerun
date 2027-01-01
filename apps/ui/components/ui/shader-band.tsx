'use client'

import { brandBandColors, isWhiteLabel } from '@rerun/contracts'
import { Appear } from '@rerun/ui/motion'
import { DEEP_BAND_COLORS, ShaderBand } from '@rerun/ui/shader-band'
import type { CSSProperties, ReactNode } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { cn } from '@/lib/utils'

export { BRAND_BAND_COLORS, DEEP_BAND_COLORS, ShaderBand } from '@rerun/ui/shader-band'

// A field laid on a deep band: white with the band's ink, in both themes. A button takes `variant="band"`.
export const ON_DEEP_BAND = 'bg-white text-deep-band hover:bg-white/90 dark:bg-white dark:text-deep-band dark:hover:bg-white/90'

// The deep grain in the brand's colours: an organization's band is made of its own.
export function useDeepBandColors(): string[] {
    const brand = useBrand()
    return isWhiteLabel(brand) ? brandBandColors(brand.color) : DEEP_BAND_COLORS
}

// The band that carries a form or a figure (the invitation of Members, the plan of Billing): the deep
// grain, its glow under it, white on top. An organization's band is made of its own colour, and so is the
// ink of what is laid on it.
export function DeepBand({ className, colors: chosen, children }: { className?: string; colors?: string[]; children: ReactNode }) {
    const brand = useBrand()
    const brandColors = useDeepBandColors()
    const colors = chosen ?? brandColors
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
