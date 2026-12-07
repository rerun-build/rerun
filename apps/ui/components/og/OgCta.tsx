'use client'

import { Button } from '@rerun/ui/primitives'

// `animated: false` is not cosmetic: OgReadyMarker waits for every animation to finish or freeze
// before letting rerun-shot trigger the capture.
export function OgCta({ label }: { label: string }) {
    return (
        <Button size="lg" highlight={{ animated: false }} className="h-auto rounded-xl px-7 py-3.5 text-xl">
            {label}
        </Button>
    )
}
