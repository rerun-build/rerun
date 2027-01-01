'use client'

import { youtubeEmbedUrl, youtubeThumbnailUrls } from '@rerun/contracts'
import { useState } from 'react'

import { cn } from '../cn'
import { useKitTranslations } from '../locale'

// YouTube is only reached once the visitor presses play: until then the page holds its picture.
export function ExpertVideo({ url, className }: { url: string; className?: string }) {
    const t = useKitTranslations()
    const [playing, setPlaying] = useState<string | null>(null)
    const thumbnail = youtubeThumbnailUrls(url)
    const embed = youtubeEmbedUrl(url, { autoplay: true })
    if (!thumbnail || !embed) return null
    return (
        <div className={cn('relative aspect-video overflow-hidden rounded-xl bg-muted ring-1 ring-border', className)}>
            {playing === url ? (
                <iframe src={embed} title={t('experts.profile.video')} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="absolute inset-0 size-full border-0" />
            ) : (
                <button type="button" aria-label={t('experts.profile.playVideo')} onClick={() => setPlaying(url)} className="group/play absolute inset-0">
                    <img
                        key={url}
                        src={thumbnail.sharp}
                        alt=""
                        className="absolute inset-0 size-full object-cover"
                        onError={event => {
                            if (event.currentTarget.src !== thumbnail.fallback) event.currentTarget.src = thumbnail.fallback
                        }}
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/10">
                        <span className="flex size-14 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md transition-colors duration-(--motion-fast) ease-standard group-hover/play:bg-black/75">
                            <svg viewBox="0 0 24 24" className="size-6 translate-x-px" fill="currentColor" aria-hidden>
                                <path d="M8 5.6v12.8a.9.9 0 0 0 1.37.77l10.4-6.4a.9.9 0 0 0 0-1.54L9.37 4.83A.9.9 0 0 0 8 5.6z" />
                            </svg>
                        </span>
                    </span>
                </button>
            )}
        </div>
    )
}
