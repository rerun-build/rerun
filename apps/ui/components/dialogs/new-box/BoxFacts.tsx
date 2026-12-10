'use client'

import { PANEL_CARD } from '@rerun/ui/primitives'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react'

import { Icon } from '@/components/ui/icon'
import { BoxIcon, FolderIcon, UsersIcon, ZapIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

const POINTS = [
    { key: 'room', icon: BoxIcon },
    { key: 'home', icon: UsersIcon },
    { key: 'shared', icon: FolderIcon },
    { key: 'free', icon: ZapIcon },
] as const

const FIRST_SLIDE_MS = 3000
const PACE_MS = 6000
const SLIDE_MS = 900
const COPIES = 4

// The neighbours peek in the lane's padding: faded out toward the edges, and blurred under a strip
// that fades in there, as on the landing's testimonials.
const FADE: CSSProperties = { maskImage: 'linear-gradient(to right, transparent, #000 2.5rem, #000 calc(100% - 2.5rem), transparent)' }
const BLUR_START: CSSProperties = { maskImage: 'linear-gradient(to right, #000, transparent)' }
const BLUR_END: CSSProperties = { maskImage: 'linear-gradient(to left, #000, transparent)' }

// What a Box is, in four cards that slide under the New Box heading: three in view from sm up, one
// below it.
export function BoxFacts({ className }: { className?: string }) {
    const t = useTranslations('dialogs.boxExplainer.points')

    const cards = POINTS.map(({ key, icon }) => (
        <div key={key} data-fact className={cn(PANEL_CARD, 'flex min-w-0 shrink-0 basis-full snap-start flex-col items-start gap-2.5 rounded-xl p-3 text-start sm:basis-[calc((100%_-_2rem)_/_3)]')}>
            <Icon size="sm" icon={icon} />
            <div className="min-w-0">
                <p className="text-sm font-medium">{t(`${key}.label`)}</p>
                <p className="text-xs text-muted-foreground">{t(`${key}.description`)}</p>
            </div>
        </div>
    ))

    return (
        <SnapSlider count={cards.length} className={cn('sm:w-[min(960px,calc(100vw-8rem))] sm:shrink-0', className)}>
            {Array.from({ length: COPIES }, (_, copy) => (
                <SliderCopy key={copy} hidden={copy > 0}>
                    {cards}
                </SliderCopy>
            ))}
        </SnapSlider>
    )
}

// `display: contents` keeps every card a flex item of the lane while the copies stay apart for React
// and for the screen reader, which reads the first one only.
function SliderCopy({ hidden, children }: { hidden: boolean; children: ReactNode }) {
    return (
        <div className="contents" aria-hidden={hidden || undefined}>
            {children}
        </div>
    )
}

function easeInOutCubic(progress: number) {
    return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2
}

function setWidthOf(lane: HTMLElement, count: number) {
    const items = lane.querySelectorAll<HTMLElement>('[data-fact]')
    return items.length > count ? Math.abs(items[count].offsetLeft - items[0].offsetLeft) : 0
}

// The cards rest, then slide on by two (one when a single card fits). The cards are laid
// four times in a row and the lane opens on the second set, so a neighbour peeks on both sides; near
// either end it jumps by one set, onto the same picture, so the loop has no end either way. The lane
// also scrolls and snaps under a finger, and a finger or a sideways wheel on it stops the slide and
// holds the next one a full pace. A hover does not hold it: the cards are read with the pointer on
// them, and a row that stops there reads as one that never moves.
function SnapSlider({ count, className, children }: { count: number; className?: string; children: ReactNode }) {
    const laneRef = useRef<HTMLDivElement>(null)
    const reducedMotion = usePrefersReducedMotion()

    useEffect(() => {
        const lane = laneRef.current
        if (!lane) return
        // A right-to-left lane scrolls toward negative offsets.
        const sign = getComputedStyle(lane).direction === 'rtl' ? -1 : 1
        lane.scrollLeft = sign * setWidthOf(lane, count)
    }, [count])

    useEffect(() => {
        const lane = laneRef.current
        if (!lane) return
        const sign = getComputedStyle(lane).direction === 'rtl' ? -1 : 1
        let frame = 0
        let timer = 0
        let sliding = false

        const recentre = () => {
            const setWidth = setWidthOf(lane, count)
            const offset = Math.abs(lane.scrollLeft)
            if (!setWidth) return
            if (offset < setWidth / 2) lane.scrollLeft += sign * setWidth
            else if (offset >= 2 * setWidth - 1) lane.scrollLeft -= sign * setWidth
        }

        const stopSlide = () => {
            cancelAnimationFrame(frame)
            sliding = false
            lane.style.scrollSnapType = ''
        }

        const advance = () => {
            const items = lane.querySelectorAll<HTMLElement>('[data-fact]')
            if (items.length <= count) return
            const laneStyle = getComputedStyle(lane)
            const pitch = Math.abs(items[1].offsetLeft - items[0].offsetLeft)
            const visible = Math.round((lane.clientWidth - 2 * (parseFloat(laneStyle.paddingInlineStart) || 0) + (parseFloat(laneStyle.columnGap) || 0)) / pitch)
            const step = pitch * Math.min(2, Math.max(1, visible))

            lane.style.scrollSnapType = 'none'
            sliding = true
            recentre()
            const from = Math.abs(lane.scrollLeft)
            const start = performance.now()
            const slide = (now: number) => {
                const progress = Math.min(1, (now - start) / SLIDE_MS)
                lane.scrollLeft = sign * (from + step * easeInOutCubic(progress))
                if (progress < 1) frame = requestAnimationFrame(slide)
                else stopSlide()
            }
            frame = requestAnimationFrame(slide)
        }

        const schedule = (delay: number) => {
            clearTimeout(timer)
            timer = window.setTimeout(() => {
                advance()
                schedule(PACE_MS)
            }, delay)
        }

        // A vertical wheel scrolls the form under the lane: it leaves the cards alone.
        const onGesture = (event: Event) => {
            if (event instanceof WheelEvent && Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
            stopSlide()
            schedule(PACE_MS)
        }
        const onScroll = () => {
            if (!sliding) recentre()
        }

        lane.addEventListener('scroll', onScroll, { passive: true })
        if (!reducedMotion) {
            lane.addEventListener('pointerdown', onGesture, { passive: true })
            lane.addEventListener('wheel', onGesture, { passive: true })
            schedule(FIRST_SLIDE_MS)
        }

        return () => {
            lane.removeEventListener('scroll', onScroll)
            lane.removeEventListener('pointerdown', onGesture)
            lane.removeEventListener('wheel', onGesture)
            clearTimeout(timer)
            stopSlide()
        }
    }, [count, reducedMotion])

    return (
        // Sized by its parent, never by its sixteen cards in a row: without the containment they
        // stretch the New Box column past a phone screen.
        <div className={cn('relative w-full [contain:inline-size]', className)}>
            <div ref={laneRef} className="flex snap-x snap-mandatory scroll-px-10 gap-4 overflow-x-auto px-10 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={FADE}>
                {children}
            </div>
            <span aria-hidden className="pointer-events-none absolute inset-y-0 start-0 w-10 backdrop-blur-[3px] rtl:-scale-x-100" style={BLUR_START} />
            <span aria-hidden className="pointer-events-none absolute inset-y-0 end-0 w-10 backdrop-blur-[3px] rtl:-scale-x-100" style={BLUR_END} />
        </div>
    )
}
