'use client'

import { BrainDiagramPicture } from '@/components/brain/editor/diagram/BrainDiagramPicture'
import { BrandLogo } from '@/components/brand/BrandLogo'
import { useBrand } from '@/components/brand/BrandProvider'
import type { HelpArticle, HelpGroupKey, HelpIndex, HelpSearchHit } from '@/lib/brand/help-center'
import { docsAnchor } from '@/lib/foreman/search-docs'
import { ArrowLeftIcon, ArrowRightIcon, BotIcon, CodeIcon, CompassIcon, LayersIcon, LayoutGridIcon, MailIcon, SearchIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { Markdown, type MarkdownComponents } from '@rerun/ui/markdown'
import { AnimatedList, AnimatedListItem, Appear } from '@rerun/ui/motion'
import { Button, InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR } from '@rerun/ui/primitives'
import { hasWordmark, isWhiteLabel } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { isValidElement, useEffect, useState, type ComponentType, type ReactNode } from 'react'

export const HELP_GROUP_ICONS: Record<HelpGroupKey, ComponentType<{ className?: string }>> = {
    start: CompassIcon,
    workspace: LayoutGridIcon,
    coworkers: BotIcon,
    templates: LayersIcon,
    api: CodeIcon,
}

export const helpHref = (basePath: string, slug?: string): string => (slug ? `${basePath}/${slug}` : basePath)

const SEARCH_DELAY_MS = 200

// The organization's lettering, or its icon and its name, then what the page is.
// `onColor`: laid on the coloured head of the home page, in white. `title`: another page of the address.
export function HelpBrandMark({ basePath, title, onColor, className }: { basePath: string; title?: string; onColor?: boolean; className?: string }) {
    const t = useTranslations('publicPages.helpCenter')
    const brand = useBrand()
    const wordmark = isWhiteLabel(brand) && hasWordmark(brand)
    return (
        <Link href={basePath} className={cn('flex min-w-0 items-center gap-2.5', className)}>
            <BrandLogo size="sm" wordmark wordmarkTheme={onColor ? 'dark' : undefined} />
            {!wordmark && <span className={cn('truncate text-sm font-semibold', onColor && 'text-white')}>{brand.name}</span>}
            <span className={cn('hidden shrink-0 text-sm sm:inline', onColor ? 'text-white/75' : 'text-muted-foreground')}>{title ?? t('title')}</span>
        </Link>
    )
}

export function HelpContactButton({ variant = 'outline', className }: { variant?: 'outline' | 'ghost' | 'secondary'; className?: string }) {
    const t = useTranslations('publicPages.helpCenter')
    const { supportEmail } = useBrand()
    if (!supportEmail) return null
    return (
        <Button asChild variant={variant} size="sm" className={className}>
            <a href={`mailto:${supportEmail}`}>
                <MailIcon />
                {t('contact')}
            </a>
        </Button>
    )
}

// The results open over the page, under the field. The server ranks them: the browser never holds the
// whole help center.
export function HelpSearch({ search, size = 'default', className }: { search: (query: string) => Promise<HelpSearchHit[]>; size?: 'default' | 'lg'; className?: string }) {
    const t = useTranslations('publicPages.helpCenter')
    const [query, setQuery] = useState('')
    const [open, setOpen] = useState(false)
    const [answer, setAnswer] = useState<{ query: string; hits: HelpSearchHit[] } | null>(null)
    const asked = query.trim()

    useEffect(() => {
        if (asked.length < 2) return
        let current = true
        const timer = setTimeout(() => {
            search(asked)
                .then(hits => current && setAnswer({ query: asked, hits }))
                .catch(() => current && setAnswer({ query: asked, hits: [] }))
        }, SEARCH_DELAY_MS)
        return () => {
            current = false
            clearTimeout(timer)
        }
    }, [asked, search])

    const shown = asked.length > 1 && open && answer !== null
    const hits = answer?.hits ?? []

    return (
        <div className={cn('relative w-full', className)} onFocus={() => setOpen(true)} onBlur={event => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}>
            <InputGroup className={cn(size === 'lg' && 'h-12 rounded-xl text-base')}>
                <InputGroupAddon>
                    <SearchIcon className={cn(size === 'lg' && 'size-5')} />
                </InputGroupAddon>
                <InputGroupInput value={query} onChange={event => setQuery(event.target.value)} placeholder={t('search')} className={cn(size === 'lg' && 'text-base')} aria-label={t('search')} />
                {query && (
                    <InputGroupAddon align="inline-end">
                        <InputGroupButton size="icon-xs" onClick={() => setQuery('')} aria-label={t('clear')}>
                            <XIcon />
                        </InputGroupButton>
                    </InputGroupAddon>
                )}
            </InputGroup>
            <Appear preset="drop" show={shown} className="absolute inset-x-0 top-full z-30 mt-2">
                <div className="max-h-[min(28rem,70vh)] overflow-hidden overflow-y-auto rounded-xl border border-border bg-popover text-start text-popover-foreground shadow-lg">
                    {hits.length === 0 ? (
                        <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t('noResults', { query: answer?.query ?? asked })}</p>
                    ) : (
                        <AnimatedList>
                            {hits.map(hit => (
                                <AnimatedListItem key={hit.href} className="group/row">
                                    <Link href={hit.href} onClick={() => setOpen(false)} className={cn('flex flex-col gap-0.5 px-4 py-3', PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR)}>
                                        <span className="truncate text-sm font-medium text-foreground">{hit.title}</span>
                                        {hit.page && <span className="truncate text-xs text-muted-foreground">{hit.page}</span>}
                                        <span className="line-clamp-2 text-xs text-muted-foreground">{hit.snippet}</span>
                                    </Link>
                                </AnimatedListItem>
                            ))}
                        </AnimatedList>
                    )}
                </div>
            </Appear>
        </div>
    )
}

function textOf(node: ReactNode): string {
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
    return ''
}

const headingId = (children: ReactNode): string => docsAnchor(textOf(children))

// A link to another article stays in the page; any other opens beside it.
const ARTICLE_COMPONENTS: MarkdownComponents = {
    a: ({ href, children }) =>
        href?.startsWith('/') ? (
            <Link href={href}>{children}</Link>
        ) : (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                {children}
            </a>
        ),
    h2: ({ children }) => (
        <h2 id={headingId(children)} className="scroll-mt-24">
            {children}
        </h2>
    ),
    h3: ({ children }) => (
        <h3 id={headingId(children)} className="scroll-mt-24">
            {children}
        </h3>
    ),
    h4: ({ children }) => (
        <h4 id={headingId(children)} className="mt-4 mb-1 scroll-mt-24 text-[15px] font-semibold text-foreground">
            {children}
        </h4>
    ),
    pre: ({ node, children }) => {
        const code = node?.children[0]
        const classes = code?.type === 'element' ? code.properties.className : undefined
        if (code?.type === 'element' && Array.isArray(classes) && classes.includes('language-mermaid')) {
            const source = code.children.map(child => (child.type === 'text' ? child.value : '')).join('')
            return <BrainDiagramPicture source={source} className="my-4 rounded-xl bg-muted/50" />
        }
        return <pre>{children}</pre>
    },
    table: ({ children }) => (
        <div className="my-4 overflow-x-auto rounded-xl bg-muted/50">
            <table className="w-full text-sm [&_td]:border-t [&_td]:border-border/60 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:px-3 [&_th]:py-2 [&_th]:text-start [&_th]:font-medium">{children}</table>
        </div>
    ),
}

export function HelpArticleBody({ article, className }: { article: HelpArticle; className?: string }) {
    return <Markdown content={article.markdown} components={ARTICLE_COMPONENTS} className={cn('text-[15px] text-foreground/85', className)} />
}

export function HelpArticleHead({ article, eyebrow, className }: { article: HelpArticle; eyebrow?: ReactNode; className?: string }) {
    return (
        <header className={cn('flex flex-col gap-2', className)}>
            {eyebrow && <div className="text-sm text-muted-foreground">{eyebrow}</div>}
            <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{article.title}</h1>
            {article.description && <p className="text-base text-pretty text-muted-foreground sm:text-lg">{article.description}</p>}
        </header>
    )
}

// The article before and after this one, in the order of the whole help center.
export function HelpPager({ index, slug, basePath, className }: { index: HelpIndex; slug: string; basePath: string; className?: string }) {
    const t = useTranslations('publicPages.helpCenter')
    const order = index.groups.flatMap(group => group.articles)
    const at = order.findIndex(article => article.slug === slug)
    const previous = at > 0 ? order[at - 1] : null
    const next = at >= 0 && at < order.length - 1 ? order[at + 1] : null
    if (!previous && !next) return null
    return (
        <nav className={cn('grid gap-2 sm:grid-cols-2', className)}>
            {previous ? <PagerLink href={helpHref(basePath, previous.slug)} label={t('previous')} title={previous.title} icon={ArrowLeftIcon} /> : <span />}
            {next && <PagerLink href={helpHref(basePath, next.slug)} label={t('next')} title={next.title} icon={ArrowRightIcon} end />}
        </nav>
    )
}

function PagerLink({ href, label, title, icon: Glyph, end }: { href: string; label: string; title: string; icon: ComponentType<{ className?: string }>; end?: boolean }) {
    return (
        <Link href={href} className={cn('group flex flex-col gap-1 rounded-xl bg-muted/50 px-4 py-3', PANEL_ROW_HOVER, end && 'items-end text-end')}>
            <span className={cn('flex items-center gap-1.5 text-xs text-muted-foreground', end && 'flex-row-reverse')}>
                <Glyph className="size-3.5" />
                {label}
            </span>
            <span className="line-clamp-1 text-sm font-medium text-foreground">{title}</span>
        </Link>
    )
}
