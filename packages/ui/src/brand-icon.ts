export { brandIconToneFromUrl, withBrandIconTone, type BrandIconTone } from '@rerun/contracts'
import { brandIconToneFromUrl } from '@rerun/contracts'

// An asset only contrasts with the surface on one side: the dark mark is whitened in dark theme, the
// white mark blackened in light theme. The variables carry the other half (`none` on the surface where
// the asset already shows, see styles.css).
export function brandIconFilter(src: string): string | undefined {
    const tone = brandIconToneFromUrl(src)
    if (tone === 'dark') return 'var(--dark-brand-icon-filter)'
    if (tone === 'light') return 'var(--light-brand-icon-filter)'
    return undefined
}
