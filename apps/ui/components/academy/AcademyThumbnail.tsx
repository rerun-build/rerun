'use client'

import { Play } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { formatClock } from '@rerun/i18n/format'
import { Badge } from '@rerun/ui/primitives'
import { youtubeThumbnailUrls } from '@rerun/contracts'
import type { SyntheticEvent } from 'react'

import type { AcademyGuide } from './academy'

// `sm` drops the play glyph: at list-row size it would cover the whole picture.
export function AcademyThumbnail({ guide, size = 'md', className }: { guide: AcademyGuide; size?: 'sm' | 'md'; className?: string }) {
    const thumbnail = youtubeThumbnailUrls(guide.videoUrl)
    // A video without the sharp size answers it with a 404 that still carries a 120x90 grey picture,
    // which loads instead of failing.
    const showFallback = (event: SyntheticEvent<HTMLImageElement>) => {
        const image = event.currentTarget
        if (thumbnail && image.naturalWidth <= 120 && image.src !== thumbnail.fallback) image.src = thumbnail.fallback
    }

    return (
        <span className={cn('relative block aspect-video overflow-hidden rounded-lg border bg-muted', className)}>
            {thumbnail && (
                <img
                    src={thumbnail.sharp}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                    onLoad={showFallback}
                    onError={showFallback}
                />
            )}
            {size === 'md' && (
                <span className="absolute inset-0 grid place-items-center">
                    <span className="grid size-10 place-items-center rounded-full bg-white/90 text-black shadow-sm backdrop-blur-sm transition-colors group-hover:bg-white">
                        <Play className="size-4 translate-x-px" />
                    </span>
                </span>
            )}
            <Badge size="xs" fill="media" tone="white" glow={false} className={cn('absolute', size === 'sm' ? 'end-1 bottom-1 px-1.5' : 'end-2 bottom-2')}>
                {formatClock(guide.durationSeconds * 1000)}
            </Badge>
        </span>
    )
}
