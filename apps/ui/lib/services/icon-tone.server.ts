import type { BrandIconTone } from '@rerun/ui/brand-icon'

import { safeSharp } from '@/lib/images/safe-sharp'
import { classifyRgbaPixels } from './icon-tone'

const SAMPLE_SIZE = 64

export async function analyzeBrandIconTone(bytes: Uint8Array): Promise<BrandIconTone> {
    const { data } = await (await safeSharp(bytes, { failOn: 'none' }))
        .resize(SAMPLE_SIZE, SAMPLE_SIZE, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })

    return classifyRgbaPixels(data)
}
