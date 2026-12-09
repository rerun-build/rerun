'use client'

import { youtubeEmbedUrl } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import type { AcademyGuide } from './academy'
import { AcademyThumbnail } from './AcademyThumbnail'

// The poster stays until a click, so opening a list never loads a YouTube frame per guide.
export function AcademyPlayer({ guide }: { guide: AcademyGuide }) {
    const t = useTranslations('layout.academy')
    const [playing, setPlaying] = useState(false)

    if (!playing) {
        return (
            <button type="button" onClick={() => setPlaying(true)} aria-label={t('play', { title: guide.title })} className="group block w-full text-start">
                <AcademyThumbnail guide={guide} />
            </button>
        )
    }

    return (
        <span className="relative block aspect-video w-full overflow-hidden rounded-lg border bg-black">
            <iframe src={youtubeEmbedUrl(guide.videoUrl, { autoplay: true }) ?? guide.videoUrl} title={guide.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="absolute inset-0 size-full" />
        </span>
    )
}
