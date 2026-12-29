'use client'

import { brandBandColors, changelogWeekEnd, groupChangelogByWeek, type ChangelogWeek } from '@rerun/contracts'
import { formatDateRange } from '@rerun/i18n/format'
import { Markdown } from '@rerun/ui/markdown'
import { Appear } from '@rerun/ui/motion'
import { Button } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'

import { useBrand } from '@/components/brand/BrandProvider'
import { HelpBrandMark, HelpContactButton } from '@/components/help-center/HelpCenterParts'
import { ShaderBand } from '@/components/ui/shader-band'
import type { ClientUpdate } from '@/lib/changelog/feed.server'
import { BookOpenIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { ClientChangelogTimeline, TimelineDot } from './ClientChangelogTimeline'
import { ClientUpdateHighlight } from './ClientUpdateHighlight'

type ClientUpdatesWeek = ChangelogWeek<ClientUpdate>

type ClientChangelogProps = { updates: ClientUpdate[]; basePath: string; helpUrl: string }

// The public changelog of an organization, at `/changelog` on its address: the page of
// rerun.build/changelog, week by week, under the coloured head of the organization's help center.
export function ClientChangelog({ updates, basePath, helpUrl }: ClientChangelogProps) {
    const t = useTranslations('changelog.page')
    const helpCenter = useTranslations('publicPages.helpCenter')('title')
    const brand = useBrand()
    return (
        <div className="min-h-dvh bg-background text-foreground">
            <section className="relative isolate">
                <ShaderBand colors={brandBandColors(brand.color)} className="-z-10" />
                <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 pt-5 sm:px-6">
                    <HelpBrandMark basePath={basePath} title={t('title')} onColor className="me-auto" />
                    <Button asChild size="sm" variant="secondary" className="max-sm:px-2">
                        <Link href={helpUrl} aria-label={helpCenter}>
                            <BookOpenIcon />
                            <span className="max-sm:hidden">{helpCenter}</span>
                        </Link>
                    </Button>
                    <HelpContactButton variant="secondary" />
                </div>
                <Appear className="flex flex-col items-center gap-4 px-4 pt-12 pb-24 text-center text-white [text-shadow:0_1px_16px_rgb(0_0_0/0.25)] sm:pt-16 sm:pb-28">
                    {updates.length > 0 && <p className="rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-xs font-medium backdrop-blur">{t('count', { count: updates.length })}</p>}
                    <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{t('title')}</h1>
                </Appear>
            </section>
            <main className="mx-auto max-w-5xl px-4 pb-20 sm:px-6">
                {updates.length === 0 ? (
                    <p className="py-24 text-center text-sm text-muted-foreground">{t('empty')}</p>
                ) : (
                    <ClientChangelogTimeline>
                        {groupChangelogByWeek(updates, update => update.publishedAt).map(week => (
                            <Week key={week.start} week={week} />
                        ))}
                    </ClientChangelogTimeline>
                )}
            </main>
        </div>
    )
}

function Week({ week }: { week: ClientUpdatesWeek }) {
    const t = useTranslations('changelog.page')
    const locale = useLocale()
    const range = formatDateRange(new Date(week.start), changelogWeekEnd(week.start), locale, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    const summary = (['highlights', 'improvements', 'fixes'] as const).flatMap(kind => (week[kind].length ? [t(`summary.${kind}`, { count: week[kind].length })] : []))
    const anchor = `week-${week.start.slice(0, 10)}`
    return (
        <section id={anchor} aria-label={range} className="relative scroll-mt-24 pb-20 last:pb-0">
            <TimelineDot />
            <div className="grid gap-4 ps-8 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-0 md:ps-0">
                <div className="md:sticky md:top-24 md:self-start md:pe-3 md:pt-1">
                    <h2 className="font-semibold tracking-tight">
                        <a href={`#${anchor}`}>{range}</a>
                    </h2>
                    <p className="mt-1 text-sm font-medium text-muted-foreground">{summary.join(' · ')}</p>
                </div>
                <div className="min-w-0 space-y-14 md:ps-12">
                    {week.highlights.map(update => (
                        <ClientUpdateHighlight key={update.id} update={update} />
                    ))}
                    <SmallChanges week={week} className={cn(week.highlights.length > 0 && 'border-t border-border pt-10')} />
                </div>
            </div>
        </section>
    )
}

function SmallChanges({ week: { improvements, fixes }, className }: { week: ClientUpdatesWeek; className?: string }) {
    const t = useTranslations('changelog.page')
    if (!improvements.length && !fixes.length) return null
    return (
        <div className={cn('grid gap-8', className)}>
            {improvements.length > 0 && (
                <section>
                    <h3 className="text-sm font-medium text-muted-foreground">{t('improvements')}</h3>
                    <ul className="mt-4 space-y-4">
                        {improvements.map(update => (
                            <li key={update.id} id={update.slug} dir="auto" className="scroll-mt-24">
                                <a href={`#${update.slug}`} className="font-medium hover:underline">
                                    {update.title}
                                </a>
                                {update.bodyMd && <Markdown content={update.bodyMd} className="mt-1 text-[15px] text-muted-foreground" />}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {fixes.length > 0 && (
                <section>
                    <h3 className="text-sm font-medium text-muted-foreground">{t('fixes')}</h3>
                    <ul className="mt-4 list-disc space-y-2 ps-4 text-[15px] text-foreground/80 marker:text-muted-foreground/50">
                        {fixes.map(update => (
                            <li key={update.id} id={update.slug} className="scroll-mt-24 ps-1">
                                <bdi>{update.title}</bdi>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    )
}
