'use client'

import { useState } from 'react'
import { cn } from '../cn'

export type WorkspaceLogoImageProps = {
    src: string
    fallbackSrc?: string
    className?: string
}

// The icon may come from the company's website, so a third-party service that can stop serving it, or
// from a file missing from the install's storage: a broken image shows on every page, hence the
// fallback at the first failure.
export function WorkspaceLogoImage({ src, fallbackSrc, className }: WorkspaceLogoImageProps) {
    const [failedSrc, setFailedSrc] = useState<string | null>(null)
    const failed = failedSrc === src

    // Rendered on the server, an already broken image has finished failing before React attaches its
    // listeners: its `error` will never come, and only the node's state tells.
    const catchFailedBeforeHydration = (node: HTMLImageElement | null) => {
        if (node?.complete && node.naturalWidth === 0 && node.getAttribute('src') === src) setFailedSrc(src)
    }

    return <img ref={catchFailedBeforeHydration} src={failed && fallbackSrc ? fallbackSrc : src} alt="" onError={() => setFailedSrc(src)} className={cn(className, failed && !fallbackSrc && 'bg-muted')} />
}
