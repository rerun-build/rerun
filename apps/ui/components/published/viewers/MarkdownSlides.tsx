import { PresentationIcon } from '@/lib/icons'
import { splitMarkdownSlides } from '@/lib/published/viewer-kind'
import { useTranslations } from 'next-intl'
import { slideFit } from './slide-fit'
import { SlideStage } from './SlideStage'
import { ViewerPage, ViewerTopBar } from './ViewerChrome'
import { ViewerMarkdown } from './ViewerMarkdown'

const MAX_SLIDES = 500

export function MarkdownSlides({ slug, name, markdown, textTruncated }: { slug: string; name: string; markdown: string; textTruncated: boolean }) {
    const t = useTranslations('published.viewer')
    const all = splitMarkdownSlides(markdown)
    const slides = all.slice(0, MAX_SLIDES)
    const contents = slides.map((slide, index) => <ViewerMarkdown key={index} content={slide} />)
    if (textTruncated || all.length > MAX_SLIDES) contents.push(<p key="truncated" className="text-sm text-muted-foreground">{t('truncated')}</p>)
    return (
        <ViewerPage slug={slug} bar={<ViewerTopBar icon={PresentationIcon} name={name} meta={t('slides', { count: slides.length })} />} className="overflow-hidden">
            <SlideStage
                slides={contents.map((content, index) => (
                    <div key={index} className="aspect-video overflow-auto rounded-lg bg-card p-[6%] text-card-foreground shadow-2xl ring-1 ring-white/10" style={slideFit(16 / 9)}>
                        {content}
                    </div>
                ))}
            />
        </ViewerPage>
    )
}
