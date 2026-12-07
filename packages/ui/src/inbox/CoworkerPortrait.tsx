'use client'

import { portraitInitials } from '@rerun/contracts'
import { useState, type ReactNode } from 'react'

import { cn } from '../cn'
import type { BuddyMood } from '../iso-grid/types'

// What a coworker of a white label workspace shows: an image of the library or one uploaded for it,
// or else its initials.
export type PortraitArt = { imageUrl?: string | null }

type PortraitFaceProps = PortraitArt & { initials: string; className?: string }

// The art alone, filling the box it is put in: its shape is the box's.
export function PortraitFace({ imageUrl, initials, className }: PortraitFaceProps) {
    const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
    const fill = cn('absolute inset-0 flex items-center justify-center overflow-hidden select-none', className)

    if (imageUrl && brokenUrl !== imageUrl) {
        return (
            <span className={fill}>
                {/* eslint-disable-next-line @next/next/no-img-element -- the organization's own bucket, sized at upload */}
                <img src={imageUrl} alt="" draggable={false} onError={() => setBrokenUrl(imageUrl)} className="size-full object-cover" />
            </span>
        )
    }
    return (
        <span className={cn(fill, 'bg-brand font-semibold')} style={{ color: 'var(--brand-ink, #fff)' }}>
            {initials}
        </span>
    )
}

type CoworkerPortraitProps = PortraitArt & {
    // Its initials when it has no image.
    name: string
    mood?: BuddyMood
    // Width in pixels of the square it fills, ring included.
    size: number
    // False holds the ring still: a long list of coworkers should not twinkle.
    animated?: boolean
    // Sits on its bottom end corner.
    badge?: ReactNode
    className?: string
}

const STATE_COLOR: Partial<Record<BuddyMood, string>> = {
    working: 'var(--brand)',
    waiting: 'var(--attention)',
    error: 'var(--destructive)',
}

// Under this size one letter is all the disc has room for.
const TWO_LETTERS_FROM = 28

export function initialsOf(name: string, size: number) {
    return portraitInitials(name, size < TWO_LETTERS_FROM ? 1 : 2)
}

// A coworker of a white label workspace in a ring that says what it is doing.
export function CoworkerPortrait({ name, imageUrl, mood = 'idle', size, animated = true, badge, className }: CoworkerPortraitProps) {
    const ring = Math.max(1.5, Math.round(size * 0.06 * 2) / 2)
    const inset = ring + Math.max(1, Math.round(size * 0.035 * 2) / 2)
    const faceSide = size - inset * 2
    const color = STATE_COLOR[mood]

    return (
        <span aria-hidden className={cn('relative inline-flex shrink-0', className)} style={{ width: size, height: size }}>
            <span
                className={cn('absolute inset-0 rounded-full border-solid', color ? '' : 'border-foreground/10', animated && mood === 'working' && 'motion-safe:animate-pulse')}
                style={{ borderWidth: color ? ring : 1, borderColor: color }}
            />
            <span className={cn('absolute overflow-hidden rounded-full', mood === 'asleep' && 'opacity-60 grayscale')} style={{ inset, fontSize: Math.max(7, Math.round(faceSide * 0.4)), lineHeight: 1 }}>
                <PortraitFace imageUrl={imageUrl} initials={initialsOf(name, size)} className="rounded-full" />
            </span>
            {badge && <span className="absolute -end-1 -bottom-1 flex">{badge}</span>}
        </span>
    )
}
