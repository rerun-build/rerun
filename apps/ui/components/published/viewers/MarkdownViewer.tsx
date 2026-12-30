import { useLocale, useTranslations } from 'next-intl'
import { relativeDate } from '@/lib/data/friendly-columns'
import { FileTextIcon } from '@/lib/icons'
import { ViewerPage, ViewerTopBar } from './ViewerChrome'
import { ViewerMarkdown } from './ViewerMarkdown'

// "Updated yesterday", "Updated 5 min ago", but "Updated Oct 28".
function updatedLabel(updatedAt: string, locale: string): string {
    const when = relativeDate(updatedAt, locale)
    return /^[A-Z][a-z]{2} \d/.test(when) ? when : when.charAt(0).toLowerCase() + when.slice(1)
}

export function MarkdownViewer({ slug, name, markdown, textTruncated, updatedAt }: { slug: string; name: string; markdown: string; textTruncated: boolean; updatedAt: string }) {
    const t = useTranslations('published.viewer')
    const locale = useLocale()
    return (
        <ViewerPage slug={slug} bar={<ViewerTopBar icon={FileTextIcon} name={name} meta="Markdown" />}>
            <article className="mx-auto flex max-w-[680px] flex-col px-6 pt-12 pb-24 max-md:px-5 max-md:pt-8">
                <p className="mb-4 text-xs text-muted-foreground">{t('updated', { when: updatedLabel(updatedAt, locale) })}</p>
                <ViewerMarkdown content={markdown} />
                {textTruncated && <p className="mt-8 text-xs text-muted-foreground">{t('truncated')}</p>}
            </article>
        </ViewerPage>
    )
}
