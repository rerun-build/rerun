'use client'

import { formatNumber } from '@rerun/i18n/format'
import { ExpertAvatar, initialsFromName } from '@rerun/ui/experts'
import { StarRating } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import type { CSSProperties } from 'react'

import { WHITE_LABEL_TESTIMONIAL, testimonialCopy } from '@rerun/cloud/testimonials'

export type TrustpilotScore = { score: number; count: number }

// An agency that already resells, quoted under the form, with Rerun's Trustpilot score. A build without
// quotes nor reviews shows nothing.
export function AgencyQuote({ rating }: { rating: TrustpilotScore | null }) {
    const t = useTranslations('billing.parts')
    const locale = useLocale()
    const testimonial = WHITE_LABEL_TESTIMONIAL
    if (!testimonial) return rating && <TrustpilotRating {...rating} />
    const copy = testimonialCopy(testimonial, locale)
    return (
        <div className="space-y-3">
            <figure className="space-y-3">
                <blockquote dir="auto" className="text-sm leading-snug font-medium text-pretty">
                    {t('quoted', { quote: copy.quote })}
                </blockquote>
                <figcaption className="flex items-center gap-2.5">
                    <ExpertAvatar initials={initialsFromName(testimonial.author)} src={testimonial.avatar} alt={testimonial.author} rounded="rounded-full" className="size-7 shrink-0 text-[10px]" />
                    <span className="min-w-0 text-xs">
                        <span className="font-medium">{testimonial.author}</span>
                        <span className="text-muted-foreground">
                            {' · '}
                            {copy.role}, {testimonial.company}
                        </span>
                    </span>
                    {testimonial.companyLogo && <img src={testimonial.companyLogo} alt="" className="ms-auto size-5 object-contain" />}
                </figcaption>
            </figure>
            {rating && <TrustpilotRating {...rating} className="border-t border-border pt-3" />}
        </div>
    )
}

const TRUSTPILOT_PAGE = 'https://www.trustpilot.com/review/rerun.build'
const WORDMARK = 'url(/reviews/trustpilot.svg) center / contain no-repeat'

function TrustpilotRating({ score, count, className }: TrustpilotScore & { className?: string }) {
    const t = useTranslations('organization.start.rating')
    const locale = useLocale()
    const shown = formatNumber(score, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    return (
        <div className={className}>
            <a href={TRUSTPILOT_PAGE} target="_blank" rel="noopener noreferrer" className="flex w-fit flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:text-foreground">
                <span role="img" aria-label="Trustpilot" className="block h-4 w-16 bg-current" style={{ mask: WORDMARK, WebkitMask: WORDMARK } as CSSProperties} />
                <StarRating score={score} label={t('score', { score: shown })} />
                <span>
                    <span aria-hidden className="font-medium text-foreground">
                        {shown}
                    </span>
                    {' · '}
                    {t('reviews', { count })}
                </span>
            </a>
        </div>
    )
}
