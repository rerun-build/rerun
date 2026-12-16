'use client'

import { isWhiteLabel } from '@rerun/contracts'
import { Logo } from '@rerun/ui/logo'
import { useMemo } from 'react'
import { toQR } from 'toqr'

import { useBrand } from '@/components/brand/BrandProvider'
import { cn } from '@/lib/utils'

// toqr's `ECLevel.H`: the highest correction survives the logo laid over the middle of the code.
const HIGH_CORRECTION = 2
const QUIET_ZONE = 2

function modulesPath(content: string) {
    const modules = toQR(content, HIGH_CORRECTION)
    const side = Math.sqrt(modules.length)
    const logoSide = Math.ceil(side * 0.24)
    const logoStart = Math.floor((side - logoSide) / 2)
    const underLogo = (x: number, y: number) => x >= logoStart && x < logoStart + logoSide && y >= logoStart && y < logoStart + logoSide
    let path = ''
    for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
            if (modules[y * side + x] && !underLogo(x, y)) path += `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`
        }
    }
    return { path, viewBox: side + QUIET_ZONE * 2 }
}

// Always dark on white, in both themes: a phone's camera reads it best that way. Its middle carries the
// mark of the app it opens: Rerun's, or the organization's icon.
export function MobileAppQr({ url, label, className }: { url: string; label: string; className?: string }) {
    const brand = useBrand()
    const { path, viewBox } = useMemo(() => modulesPath(url), [url])
    return (
        <div className={cn('relative aspect-square shrink-0 rounded-xl bg-white p-1 ring-1 ring-black/5', className)}>
            <svg viewBox={`0 0 ${viewBox} ${viewBox}`} role="img" aria-label={label} className="size-full" shapeRendering="crispEdges">
                <path d={path} fill="#0a0a0a" />
            </svg>
            <span className="absolute inset-0 m-auto flex size-[22%] items-center justify-center rounded-[22%] bg-white">
                {!isWhiteLabel(brand) ? <Logo size="sm" compact className="size-[86%]" /> : brand.iconUrl && <img src={brand.iconUrl} alt="" className="size-[86%] rounded-[22%] object-cover" />}
            </span>
        </div>
    )
}
