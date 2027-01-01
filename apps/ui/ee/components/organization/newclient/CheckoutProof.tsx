'use client'

import type { CheckoutProof as Proof, SiteScore } from '@rerun/cloud/testimonials.server'
import { testimonialCopy, WHITE_LABEL_TESTIMONIAL } from '@rerun/cloud/testimonials'
import { formatNumber } from '@rerun/i18n/format'
import { ExpertAvatar, initialsFromName } from '@rerun/ui/experts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { MOTION } from '@rerun/ui/motion'
import { STAR_PATH, StarRating, STARS } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

type ReviewSource = SiteScore['source']
type Slide = { id: string; quote: string; author: string; line: string; avatar: ReactNode; mark: ReactNode }

const TURN_MS = 7_000
const LOGO_WIDTH: Record<ReviewSource, string> = { appsumo: 'w-[4.5rem]', trustpilot: 'w-[4.25rem]' }
const APPSUMO_GOLD = '#ffbc00'

// The sites' own marks, drawn as masks in the ink of the page.
function SiteLogo({ source, label, className }: { source: ReviewSource; label?: string; className: string }) {
    const mask = `url(/reviews/${source}.svg) center / contain no-repeat`
    return <span role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={cn('shrink-0', LOGO_WIDTH[source], className)} style={{ mask, WebkitMask: mask } as CSSProperties} />
}

function AppSumoStars({ stars }: { stars: number }) {
    return (
        <span className="flex gap-0.5">
            {STARS.map(star => {
                const fill = Math.max(0, Math.min(1, stars - star))
                return (
                    <svg key={star} viewBox="0 0 20 20" className="size-3.5">
                        <defs>
                            <linearGradient id={`appsumo-star-${star}`}>
                                <stop offset={fill} stopColor={APPSUMO_GOLD} />
                                <stop offset={fill} stopColor="var(--border)" />
                            </linearGradient>
                        </defs>
                        <path d={STAR_PATH} fill={`url(#appsumo-star-${star})`} />
                    </svg>
                )
            })}
        </span>
    )
}

function SiteRating({ site }: { site: SiteScore }) {
    const t = useTranslations('organization.newClient.checkout')
    const locale = useLocale()
    const score = formatNumber(site.score, locale, { minimumFractionDigits: 1 })
    const label = t('rating', { site: site.name, score, count: site.count })
    return (
        <a href={site.url} target="_blank" rel="noopener noreferrer" aria-label={label} className="flex min-w-0 items-center gap-2.5 rounded-full bg-background py-1.5 ps-3 pe-3.5 ring-1 ring-border transition-colors duration-(--motion-fast) ease-standard hover:bg-muted">
            <SiteLogo source={site.source} className="h-4 bg-foreground" />
            <span aria-hidden className="shrink-0">
                {site.source === 'trustpilot' ? <StarRating score={site.stars} label={label} className="[&>span]:size-3.5" /> : <AppSumoStars stars={site.stars} />}
            </span>
            <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                <span className="font-medium text-foreground">{score}</span>
                <span className="max-sm:hidden"> · {t('reviews', { count: site.count })}</span>
            </span>
        </a>
    )
}

const AVATAR = 'size-9 shrink-0'
const photo = (author: string, src?: string) => <ExpertAvatar initials={initialsFromName(author)} src={src} alt={author} rounded="rounded-full" className={cn(AVATAR, 'text-[11px]')} />

function useSlides({ reviews, sites }: Proof): Slide[] {
    const t = useTranslations('organization.newClient.checkout')
    const locale = useLocale()
    const siteName = (source: ReviewSource) => sites.find(site => site.source === source)?.name ?? source
    const quoted: Slide[] = reviews.map(({ id, quote, author, role, avatar, buddy, source }) => ({
        id,
        quote,
        author,
        line: role,
        avatar: avatar ? (
            photo(author, avatar)
        ) : (
            <span aria-hidden className={cn(AVATAR, 'flex items-center justify-center')}>
                <CoworkerFace agentId={buddy ?? id} size={32} />
            </span>
        ),
        mark: <SiteLogo source={source} label={siteName(source)} className="h-3.5 bg-muted-foreground" />,
    }))
    const agency = WHITE_LABEL_TESTIMONIAL
    if (!agency) return quoted
    const copy = testimonialCopy(agency, locale)
    return [{ id: agency.id, quote: copy.quote, author: agency.author, line: t('role', { role: copy.role, company: agency.company }), avatar: photo(agency.author, agency.avatar), mark: agency.companyLogo ? <img src={agency.companyLogo} alt={agency.company} className="size-6 object-contain" /> : null }, ...quoted]
}

function SlideBody({ slide }: { slide: Slide }) {
    const t = useTranslations('organization.newClient.checkout')
    return (
        <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <blockquote dir="auto" className="max-w-[40rem] text-[1.0625rem] leading-[1.6rem] font-medium tracking-[-0.015em] text-balance">
                {t('quoted', { quote: slide.quote })}
            </blockquote>
            <figcaption className="flex max-w-full items-center justify-center gap-3">
                {slide.avatar}
                <span className="min-w-0 text-start">
                    <span className="block truncate text-sm font-medium">{slide.author}</span>
                    <span className="block truncate text-xs text-muted-foreground">{slide.line}</span>
                </span>
                {slide.mark && <span className="flex shrink-0 items-center border-s border-border ps-3">{slide.mark}</span>}
            </figcaption>
        </div>
    )
}

// Every quote lies in the same cell, hidden, so the block keeps the height of the longest and nothing jumps.
function Quotes({ slides }: { slides: Slide[] }) {
    const [index, setIndex] = useState(0)
    const [held, setHeld] = useState(false)
    const count = slides.length
    useEffect(() => {
        if (held || count < 2) return
        const timer = window.setInterval(() => setIndex(current => (current + 1) % count), TURN_MS)
        return () => window.clearInterval(timer)
    }, [held, count])
    const active = slides[index]
    return (
        <div onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} aria-live={held ? 'polite' : 'off'} className="grid [@media(max-height:860px)]:hidden">
            {slides.map(slide => (
                <div key={slide.id} aria-hidden className="invisible [grid-area:1/1]">
                    <SlideBody slide={slide} />
                </div>
            ))}
            <AnimatePresence initial={false}>
                <motion.div key={active.id} {...MOTION.fade} className="[grid-area:1/1]">
                    <SlideBody slide={active} />
                </motion.div>
            </AnimatePresence>
        </div>
    )
}

// Under the plan: what agencies and customers say, then the two review sites. A build without quotes shows nothing.
export function CheckoutProof({ proof }: { proof: Proof }) {
    const slides = useSlides(proof)
    if (!slides.length && !proof.sites.length) return null
    return (
        <figure className="flex flex-col gap-5 px-4 pt-1 sm:px-8">
            {slides.length > 0 && <Quotes slides={slides} />}
            <div className="flex flex-wrap justify-center gap-2">
                {proof.sites.map(site => (
                    <SiteRating key={site.source} site={site} />
                ))}
            </div>
        </figure>
    )
}
