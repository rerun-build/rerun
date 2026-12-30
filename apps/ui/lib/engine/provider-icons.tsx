// The kit's provider marks, plus what only the app knows: the logo of the brand it is shown under, and the
// server of a provider without a logo of its own.

import type { JSX } from 'react'
import { PROVIDER_ICONS as KIT_PROVIDER_ICONS } from '@rerun/ui/beams'
import { BrandLogo } from '@/components/brand/BrandLogo'
import { ServerIcon } from '@/lib/icons'

type IconProps = { className?: string }

function RerunIcon({ className = 'size-3.5' }: IconProps) {
    return <BrandLogo compact aria-hidden className={className} />
}

const PROVIDER_ICONS: Record<string, (p: IconProps) => JSX.Element> = { ...KIT_PROVIDER_ICONS, rerun: RerunIcon }

// Brand logo for a catalog provider id. A provider with no logo of its own — a user's own
// OpenRouter-compatible router, say — falls back to a generic server mark rather than a hole in the
// layout. No provider at all still renders nothing.
export function ProviderIcon({ provider, className = 'size-3.5' }: { provider?: string | null; className?: string }) {
    if (!provider) return null
    const Icon = PROVIDER_ICONS[provider] ?? ServerIcon
    return <Icon className={className} />
}

// The same logo as a glyph, for a tile that draws its own box (`Icon`).
export function providerGlyph(provider: string): (p: IconProps) => JSX.Element {
    return PROVIDER_ICONS[provider] ?? ServerIcon
}
