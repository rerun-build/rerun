import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { CsvViewer } from '@/components/published/viewers/CsvViewer'
import { DownloadCard } from '@/components/published/viewers/DownloadCard'
import { ImageViewer } from '@/components/published/viewers/ImageViewer'
import { MarkdownSlides } from '@/components/published/viewers/MarkdownSlides'
import { MarkdownViewer } from '@/components/published/viewers/MarkdownViewer'
import { MediaViewer } from '@/components/published/viewers/MediaViewer'
import { PdfViewer } from '@/components/published/viewers/PdfViewer'
import { workspaceBrand } from '@/lib/brand/workspace'
import { loadPublished, loadWorkspaceBrand, mayOpenWithCookies, opensInViewer, previewImageUrl, type PublishedEntry } from '@/lib/published/gate'
import { discardBody } from '@/lib/net/discard-body'
import { WAITING_REFRESH_SECONDS } from '@/lib/published/respond'
import { readForVisitor, type Unserved } from '@/lib/published/source'
import { UnservedScreen } from '@/components/published/UnservedScreen'
import { publishedOriginOf } from '@/lib/published/origin'
import { publishedSlugOfHost } from '@/lib/brand/site'
import { requestHost } from '@/lib/request-host'
import { fileNameOf, isMarkdownDeck, viewerKindOf } from '@/lib/published/viewer-kind'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { getTranslations } from 'next-intl/server'

// The root of a published host when the link is a single file a browser would only download or
// show raw: a reader for it instead. Reached through the rewrite in proxy.ts, which already let the
// visitor through; the host and the access are checked again here all the same.
export const dynamic = 'force-dynamic'

const MAX_CSV_BYTES = 2 * 1024 * 1024
// Past this size, reading Markdown freezes the browser that does it.
const MAX_MARKDOWN_BYTES = 256 * 1024

type Props = { params: Promise<{ slug: string }> }

const openableEntry = cache(async (slug: string): Promise<PublishedEntry | null> => {
    const requestHeaders = await headers()
    if ((await publishedSlugOfHost(requestHost(requestHeaders))) !== slug) return null
    const entry = await loadPublished(slug)
    if (!entry || !opensInViewer(entry)) return null
    const secure = requestHeaders.get('x-forwarded-proto')?.split(',')[0].trim() === 'https'
    return (await mayOpenWithCookies(entry, requestHeaders.get('cookie'), secure)) ? entry : null
})

type OpenedText = { state: 'ok'; text: string; truncated: boolean }

async function readText(entry: PublishedEntry, maxBytes: number): Promise<OpenedText | { state: Unserved }> {
    const read = await readForVisitor(entry, entry.storage_key, `bytes=0-${maxBytes - 1}`)
    if (read.state !== 'ok') return read
    return { state: 'ok', text: await read.response.text(), truncated: entry.size > maxBytes }
}

// The other viewers fetch the file from the browser: asked for one byte here first, a machine that is
// away shows the page that waits for it instead of a viewer that failed.
async function reachFile(entry: PublishedEntry): Promise<{ state: 'ok' | Unserved }> {
    const read = await readForVisitor(entry, entry.storage_key, 'bytes=0-0')
    if (read.state === 'ok') discardBody(read.response)
    return { state: read.state }
}

async function UnservedView({ entry, state }: { entry: PublishedEntry; state: Unserved }) {
    return (
        <>
            {state === 'waiting' && <meta httpEquiv="refresh" content={String(WAITING_REFRESH_SECONDS)} />}
            <UnservedScreen state={state} brand={await loadWorkspaceBrand(entry.workspace_id)} />
        </>
    )
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params
    const entry = await openableEntry(slug)
    const origin = entry && (await publishedOriginOf(entry))
    if (!entry || !origin) return { robots: { index: false, follow: false } }

    const [brand, product, { data: agent }, t] = await Promise.all([loadWorkspaceBrand(entry.workspace_id), workspaceBrand(entry.workspace_id), selectMaybeSingle(createServiceRoleClient(), 'agents', ['name'] as const, { id: entry.agent_id }), getTranslations('publicPages.publishedView')])
    const isPublic = entry.access === 'public'
    const title = isPublic ? (entry.title ?? fileNameOf(entry.source_path)) : t('protectedTitle')
    const description = isPublic ? (agent?.name ? t('publishedBy', { agent: agent.name, workspace: brand.name }) : t('publishedByUnknown', { workspace: brand.name })) : t('protectedDescription', { workspace: brand.name })
    const image = previewImageUrl(entry, origin)

    return {
        metadataBase: new URL(origin),
        title: { absolute: title },
        description,
        robots: { index: false, follow: false },
        openGraph: { type: 'website', siteName: product.name, title, description, url: origin, images: [{ url: image, width: 1200, height: 630 }] },
        twitter: { card: 'summary_large_image', title, description, images: [image] },
    }
}

export default async function PublishedViewPage({ params }: Props) {
    const { slug } = await params
    const entry = await openableEntry(slug)
    if (!entry) notFound()

    const name = fileNameOf(entry.source_path)
    const kind = viewerKindOf(entry.content_type, entry.source_path)

    if (kind === 'markdown' || kind === 'csv') {
        const content = await readText(entry, kind === 'csv' ? MAX_CSV_BYTES : MAX_MARKDOWN_BYTES)
        if (content.state !== 'ok') return <UnservedView entry={entry} state={content.state} />
        if (kind === 'csv') return <CsvViewer slug={slug} name={name} text={content.text} textTruncated={content.truncated} />
        if (isMarkdownDeck(entry.source_path, content.text)) return <MarkdownSlides slug={slug} name={entry.title ?? name} markdown={content.text} textTruncated={content.truncated} />
        return <MarkdownViewer slug={slug} name={name} markdown={content.text} textTruncated={content.truncated} updatedAt={entry.updated_at} />
    }
    const { state } = await reachFile(entry)
    if (state !== 'ok') return <UnservedView entry={entry} state={state} />
    if (kind === 'pdf') return <PdfViewer slug={slug} name={name} size={entry.size} />
    if (kind === 'image') return <ImageViewer slug={slug} name={name} />
    if (kind === 'video' || kind === 'audio') return <MediaViewer slug={slug} name={name} size={entry.size} kind={kind} />
    return <DownloadCard slug={slug} name={name} size={entry.size} />
}
