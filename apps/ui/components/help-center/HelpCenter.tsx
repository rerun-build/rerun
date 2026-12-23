'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { ShaderBand } from '@/components/ui/shader-band'
import type { HelpArticle, HelpArticleSummary, HelpGroupKey, HelpIndex, HelpSearchHit } from '@/lib/brand/help-center'
import { ChevronRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { brandBandColors } from '@rerun/contracts'
import { Appear, MOTION, staggerDelay } from '@rerun/ui/motion'
import { Icon, PANEL_CARD, PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR, PanelSection } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { HELP_GROUP_ICONS, HelpArticleBody, HelpArticleHead, HelpBrandMark, HelpContactButton, HelpPager, HelpSearch, helpHref } from './HelpCenterParts'

const CARD_ARTICLES = 4

export type HelpCenterProps = {
    index: HelpIndex
    found: { article: HelpArticle; groupKey: HelpGroupKey } | null
    basePath: string
    search: (query: string) => Promise<HelpSearchHit[]>
}

// The public help center of an organization, at `/help` on its address (RER-1582), in its colours: a
// coloured head with the search and the topics as cards; an article reads on one column with the rest
// of its topic under it.
export function HelpCenter({ index, found, basePath, search }: HelpCenterProps) {
    return (
        <div className="min-h-dvh bg-background text-foreground">
            {found ? (
                <>
                    <header className="sticky top-0 z-20 border-b border-border/60 bg-background/85 backdrop-blur">
                        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:px-6">
                            <HelpBrandMark basePath={basePath} className="me-auto" />
                            <HelpSearch search={search} className="hidden max-w-xs sm:block" />
                            <HelpContactButton variant="ghost" />
                        </div>
                    </header>
                    <motion.main key={found.article.slug} {...MOTION.rise} className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
                        <HelpSearch search={search} className="sm:hidden" />
                        <HelpArticleHead article={found.article} eyebrow={<Crumbs basePath={basePath} groupKey={found.groupKey} />} />
                        <HelpArticleBody article={found.article} />
                        <HelpPager index={index} slug={found.article.slug} basePath={basePath} className="border-t border-border/60 pt-6" />
                        <SiblingArticles index={index} groupKey={found.groupKey} slug={found.article.slug} basePath={basePath} />
                    </motion.main>
                </>
            ) : (
                <HelpHome index={index} basePath={basePath} search={search} />
            )}
        </div>
    )
}

function HelpHome({ index, basePath, search }: Omit<HelpCenterProps, 'found'>) {
    const t = useTranslations('publicPages.helpCenter')
    const brand = useBrand()
    return (
        <>
            <section className="relative isolate z-10">
                <ShaderBand colors={brandBandColors(brand.color)} className="-z-10" />
                <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 pt-5 sm:px-6">
                    <HelpBrandMark basePath={basePath} onColor className="me-auto" />
                    <HelpContactButton variant="secondary" />
                </div>
                <Appear className="mx-auto flex max-w-2xl flex-col items-center gap-5 px-4 pt-14 pb-20 text-center sm:pt-20 sm:pb-28">
                    <h1 className="text-3xl font-semibold tracking-tight text-balance text-white [text-shadow:0_1px_16px_rgb(0_0_0/0.25)] sm:text-4xl">{t('hero')}</h1>
                    <HelpSearch search={search} size="lg" className="max-w-xl [&_[data-slot=input-group]]:bg-background" />
                </Appear>
            </section>

            <main className="isolate mx-auto grid max-w-5xl gap-3 px-4 pb-16 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
                {index.groups.map((group, position) => (
                    <Appear key={group.key} delay={staggerDelay(position)}>
                        <TopicCard groupKey={group.key} articles={group.articles} basePath={basePath} />
                    </Appear>
                ))}
            </main>
        </>
    )
}

function TopicCard({ groupKey, articles, basePath }: { groupKey: HelpGroupKey; articles: HelpArticleSummary[]; basePath: string }) {
    const t = useTranslations('publicPages.helpCenter')
    const [expanded, setExpanded] = useState(false)
    const more = articles.length - CARD_ARTICLES
    return (
        <section className={cn('flex h-full flex-col gap-3 p-4', PANEL_CARD)}>
            <header className="flex items-center gap-3">
                <Icon icon={HELP_GROUP_ICONS[groupKey]} size="md" />
                <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium">{t(`groups.${groupKey}`)}</span>
                    <span className="text-xs text-muted-foreground">{t('articles', { count: articles.length })}</span>
                </span>
            </header>
            <TopicArticles articles={articles.slice(0, CARD_ARTICLES)} basePath={basePath} />
            <Appear preset="collapse" show={expanded} className="-mt-3">
                <TopicArticles articles={articles.slice(CARD_ARTICLES)} basePath={basePath} />
            </Appear>
            {more > 0 && !expanded && (
                <button type="button" onClick={() => setExpanded(true)} className="mt-auto flex items-center gap-1 self-start text-sm font-medium text-foreground">
                    {t('more', { count: more })}
                    <ChevronRightIcon className="size-3.5 rotate-90" />
                </button>
            )}
        </section>
    )
}

function TopicArticles({ articles, basePath }: { articles: HelpArticleSummary[]; basePath: string }) {
    return (
        <ul className="flex flex-col">
            {articles.map(article => (
                <li key={article.slug}>
                    <Link href={helpHref(basePath, article.slug)} className="flex items-center gap-1 py-1 text-sm text-muted-foreground transition-colors ease-standard duration-(--motion-fast) hover:text-foreground">
                        <span className="truncate">{article.title}</span>
                    </Link>
                </li>
            ))}
        </ul>
    )
}

function Crumbs({ basePath, groupKey }: { basePath: string; groupKey: HelpGroupKey }) {
    const t = useTranslations('publicPages.helpCenter')
    return (
        <span className="flex items-center gap-1">
            <Link href={basePath} className="hover:text-foreground">
                {t('title')}
            </Link>
            <ChevronRightIcon className="size-3.5" />
            <span>{t(`groups.${groupKey}`)}</span>
        </span>
    )
}

function SiblingArticles({ index, groupKey, slug, basePath }: { index: HelpIndex; groupKey: HelpGroupKey; slug: string; basePath: string }) {
    const t = useTranslations('publicPages.helpCenter')
    const others = index.groups.find(group => group.key === groupKey)?.articles.filter(article => article.slug !== slug) ?? []
    if (!others.length) return null
    return (
        <PanelSection label={t('inTopic', { topic: t(`groups.${groupKey}`) })}>
            <div className={cn('overflow-hidden', PANEL_CARD)}>
                {others.map(article => (
                    <Link key={article.slug} href={helpHref(basePath, article.slug)} className={cn('group/row flex flex-col gap-0.5 px-4 py-3', PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR)}>
                        <span className="text-sm font-medium">{article.title}</span>
                        <span className="line-clamp-1 text-xs text-muted-foreground">{article.description}</span>
                    </Link>
                ))}
            </div>
        </PanelSection>
    )
}
