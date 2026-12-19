'use client'

import { readBrainRevisionAction } from '@/app/api/_actions/brain.actions'
import { BrainEditor } from '@/components/brain/editor/BrainEditor'
import { BrainHistory } from '@/components/brain/BrainHistory'
import { useBrainAuthorLabel } from '@/components/brain/BrainItemProperties'
import { isCardType } from '@/lib/brain/labels'
import { BRAIN_PAGE_ICONS } from '@/lib/brain/page-icons'
import type { BrainPage, BrainRevision } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

type BrainPageHistoryProps = {
    page: BrainPage
    revisions: BrainRevision[]
    titles: Map<string, string>
    onBack: () => void
    onOpenPage: (slug: string) => void
    onOpenFile: (path: string) => void
    onRestore: (revisionId: string) => Promise<void>
}

export function BrainPageHistory({ page, revisions, titles, onBack, onOpenPage, onOpenFile, onRestore }: BrainPageHistoryProps) {
    const t = useTranslations('brain')
    const authorLabel = useBrainAuthorLabel()
    const newest = revisions[0]
    const versions = revisions.map(revision => ({
        id: revision.id,
        createdAt: revision.createdAt,
        byline: revision.proposalId ? t('history.authorFromProposal', { author: authorLabel(revision.author) }) : authorLabel(revision.author),
        title: revision.title,
    }))
    const titleOf = new Map(versions.map(version => [version.id, version.title]))

    return (
        <BrainHistory
            crumbs={[{ label: isCardType(page.type) ? t('crumbs.company') : t('crumbs.pages') }, { label: page.title, icon: BRAIN_PAGE_ICONS[page.type], onClick: onBack }, { label: t('crumbs.versionHistory') }]}
            backLabel={t('history.backToPage')}
            versions={versions}
            currentId={newest && newest.hash === page.hash ? newest.id : null}
            previewScope={`page:${page.slug}`}
            readPreview={async revisionId => {
                const found = await readBrainRevisionAction(page.slug, revisionId)
                return found ? { id: revisionId, content: found.content } : null
            }}
            renderPreview={({ id, content }) => (
                <>
                    <h1 className="text-[2rem] font-semibold leading-tight tracking-tight">{titleOf.get(id)}</h1>
                    <BrainEditor key={id} className="mt-6" content={content} editable={false} titles={titles} onOpenPage={onOpenPage} onOpenFile={onOpenFile} />
                </>
            )}
            restoreDescription={t('history.restoreDescription')}
            emptyLabel={t('history.empty')}
            onBack={onBack}
            onRestore={onRestore}
        />
    )
}
