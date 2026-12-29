'use client'

import { formatDate } from '@rerun/i18n/format'
import { Markdown } from '@rerun/ui/markdown'
import { useLocale, useTranslations } from 'next-intl'

import type { ClientUpdate } from '@/lib/changelog/feed.server'
import { cn } from '@/lib/utils'

// An announcement. The 16:9 banner of the entry carries Rerun's logo, so the frame is laid out here from
// its title and its portrait, which carry no brand: no image is ever made for an organization.
export function ClientUpdateHighlight({ update }: { update: ClientUpdate }) {
    const t = useTranslations('changelog.page')
    const locale = useLocale()
    const title = (
        <a href={`#${update.slug}`} className="hover:underline">
            {update.title}
        </a>
    )
    return (
        <article id={update.slug} className="min-w-0 scroll-mt-24">
            {update.imageUrl && (
                <div className="@container mb-6 aspect-video w-full overflow-hidden rounded-2xl border border-border bg-card shadow-sm sm:rounded-3xl">
                    <div className="grid size-full grid-cols-2 grid-rows-[minmax(0,1fr)]">
                        <div className="flex min-w-0 flex-col gap-[2cqw] p-[5cqw]">
                            <span className="font-mono text-[max(0.5rem,1.1cqw)] tracking-widest text-muted-foreground uppercase">{t('title')}</span>
                            <h3 dir="auto" className="text-[max(1rem,4cqw)] leading-[1.08] font-semibold tracking-tight text-balance">{title}</h3>
                        </div>
                        <Portrait update={update} />
                    </div>
                </div>
            )}
            <time dateTime={update.publishedAt} className="mb-2 block text-sm font-medium text-muted-foreground">
                {formatDate(update.publishedAt, locale, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}
            </time>
            {!update.imageUrl && <h3 dir="auto" className="mb-3 text-2xl font-medium tracking-tight text-balance md:text-[1.75rem] md:leading-tight">{title}</h3>}
            <div dir="auto">
                <Markdown content={update.bodyMd} className="text-base leading-relaxed text-muted-foreground" />
            </div>
        </article>
    )
}

function Portrait({ update: { imageUrl, imageDarkUrl, imageAlt } }: { update: ClientUpdate }) {
    if (!imageUrl) return null
    const fit = 'size-full min-h-0 border-s border-border object-cover'
    return (
        <>
            <img src={imageUrl} alt={imageAlt ?? ''} loading="lazy" className={cn(fit, imageDarkUrl && 'dark:hidden')} />
            {imageDarkUrl && <img src={imageDarkUrl} alt={imageAlt ?? ''} loading="lazy" className={cn(fit, 'hidden dark:block')} />}
        </>
    )
}
