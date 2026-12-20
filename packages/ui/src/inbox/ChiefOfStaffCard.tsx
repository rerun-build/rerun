'use client'

import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'

import { cn } from '../cn'
import { Orb, type OrbGaze } from '../foreman/Orb'
import { hashUnit } from '../iso-grid/iso'
import { useKitTranslations } from '../locale'
import { Button, PANEL_CARD } from '../primitives'
import type { ChiefOfStaffRecap } from './types'

type OrbPlace = {
    size: number
    at: CSSProperties
    facing: 'left' | 'right'
    /** The room the content leaves the orb, on its side of the card. */
    room?: string
}

// The six places the orb may take, one drawn per recap so the card is not the same every morning. The
// orb's side is physical, its room too: in Arabic or Hebrew a logical room would open on the other side.
const ORB_PLACES: readonly OrbPlace[] = [
    { size: 112, at: { right: -28, bottom: -32 }, facing: 'left', room: 'pr-24' },
    { size: 112, at: { left: -28, bottom: -32 }, facing: 'right', room: 'pl-24' },
    { size: 104, at: { left: -36, top: '50%', translate: '0 -50%' }, facing: 'right', room: 'pl-[5.5rem]' },
    { size: 76, at: { right: 14, top: '50%', translate: '0 -50%' }, facing: 'left', room: 'pr-24' },
    { size: 170, at: { right: -60, top: -14 }, facing: 'left', room: 'pr-28' },
    { size: 96, at: { right: -30, top: -26, rotate: '-28deg' }, facing: 'left', room: 'pr-20' },
]

// The band holds its colour as long as the title runs, on one line or three, and fades over the gap under it.
const BAND_FADE: CSSProperties = { maskImage: 'linear-gradient(to bottom, #000 calc(100% - 1.5rem), transparent)', WebkitMaskImage: 'linear-gradient(to bottom, #000 calc(100% - 1.5rem), transparent)' }

function orbPlaceOf(recapId: string): OrbPlace {
    return ORB_PLACES[Math.floor(hashUnit(recapId, 0) * ORB_PLACES.length)]
}

const GAZE_REACH_X = 160
const GAZE_REACH_Y = 120

function usePointerGaze() {
    const gaze = useRef<OrbGaze | null>(null)
    const orbRef = useRef<HTMLSpanElement>(null)
    const follow = (event: PointerEvent) => {
        const box = orbRef.current?.getBoundingClientRect()
        if (!box) return
        const clamp = (value: number) => Math.max(-1, Math.min(1, value))
        gaze.current = { x: clamp((event.clientX - (box.left + box.width / 2)) / GAZE_REACH_X), y: clamp((event.clientY - (box.top + box.height / 2)) / GAZE_REACH_Y) }
    }
    return { gaze, orbRef, handlers: { onPointerMove: follow, onPointerLeave: () => (gaze.current = null) } }
}

/**
 * What the Chief of Staff has to tell on its own (a morning recap, a heads-up gathered from the
 * coworkers), pinned on top of « Needs you »: its title, its points, and a button that opens its
 * conversation. The orb's place is drawn from the recap's id, so it stays put while the recap lives.
 * `band` is the coloured grain behind its title, which the app draws (a shader the kit does not carry)
 * without a fade of its own: the card fades it under the title.
 */
export function ChiefOfStaffCard({ recap, onOpen, band }: { recap: ChiefOfStaffRecap; onOpen: () => void; band?: ReactNode }) {
    const t = useKitTranslations()
    const { gaze, orbRef, handlers } = usePointerGaze()
    const place = orbPlaceOf(recap.id)
    return (
        <div {...handlers} className={cn('relative isolate flex flex-col overflow-hidden', PANEL_CARD)}>
            <span ref={orbRef} aria-hidden className="pointer-events-none absolute" style={place.at}>
                <Orb size={place.size} facing={place.facing} gaze={gaze} />
            </span>
            {band && (
                // Across the whole card, under the orb: the band reaches the side the orb leaves free of text.
                <div className={cn('relative px-3 pt-3 pb-7', place.room)}>
                    <span aria-hidden className="pointer-events-none absolute inset-0 -z-10" style={BAND_FADE}>
                        {band}
                    </span>
                    <h3 className="text-sm font-semibold [overflow-wrap:anywhere] text-white">{recap.title}</h3>
                </div>
            )}
            <div className={cn('relative flex min-w-0 flex-col gap-2 px-3 pb-3', !band && 'pt-3', place.room)}>
                {!band && <h3 className="text-sm font-semibold [overflow-wrap:anywhere] text-foreground">{recap.title}</h3>}
                {recap.items.length > 0 && (
                    <ul className="flex flex-col gap-1">
                        {recap.items.map((item, index) => (
                            <li key={index} className="flex min-w-0 items-baseline gap-2 text-[13px] leading-snug text-foreground/80">
                                <span aria-hidden className="size-1.5 shrink-0 -translate-y-px rounded-full bg-brand-text/70" />
                                <span className="line-clamp-2 [overflow-wrap:anywhere]">{item}</span>
                            </li>
                        ))}
                    </ul>
                )}
                <span className="flex pt-1">
                    <Button size="xs" onClick={onOpen} className={cn('w-fit', place.facing === 'right' ? 'ml-auto' : 'mr-auto')}>
                        {t('inbox.recap.open')}
                    </Button>
                </span>
            </div>
        </div>
    )
}
