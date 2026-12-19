'use client'

import { listBrainSkillRevisionsAction, readBrainSkillRevisionAction, revertBrainSkillAction } from '@/app/api/_actions/brain.actions'
import { BrainHistory, type BrainHistoryVersion } from '@/components/brain/BrainHistory'
import { useBrainAuthorLabel } from '@/components/brain/BrainItemProperties'
import { PageColumn } from '@/components/brain/BrainPageParts'
import { BrainTopBar, type BrainCrumb } from '@/components/brain/BrainTopBar'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonRows } from '@/components/ui/skeleton'
import { useActionRead } from '@/hooks/useActionRead'
import { useCan } from '@/hooks/useCan'
import { useErrorText } from '@/hooks/useErrorText'
import { LayersIcon } from '@/lib/icons'
import { heldBrainSkillRevision, type BrainSkill, type BrainSkillRevision } from '@rerun/contracts'
import { Markdown } from '@rerun/ui/markdown'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

type BrainSkillHistoryProps = {
    skill: BrainSkill
    onOpenList: () => void
    onBack: () => void
    onRestored: (skill: BrainSkill) => void
}

// Every version of a skill of the Brain, the changes made to its files outside the Brain among them.
export function BrainSkillHistory({ skill, onOpenList, onBack, onRestored }: BrainSkillHistoryProps) {
    const t = useTranslations('brain')
    const tErrors = useTranslations('errors')
    const authorLabel = useBrainAuthorLabel()
    const errorText = useErrorText()
    const canApprove = useCan('brain.approve')
    const [reads, setReads] = useState(0)
    const revisions = useActionRead(`skill-revisions:${skill.slug}:${reads}`, async () => {
        const found = await listBrainSkillRevisionsAction(skill.slug)
        if (!found) throw new Error('revisions unreadable')
        return found
    })
    const crumbs: BrainCrumb[] = [{ label: t('skills.title'), icon: LayersIcon, onClick: onOpenList }, { label: skill.name, onClick: onBack }, { label: t('crumbs.versionHistory') }]

    if (revisions.data === undefined) {
        return (
            <div className="flex min-h-0 flex-1 flex-col">
                <BrainTopBar crumbs={crumbs} />
                <PageColumn>{revisions.error ? <ReadError error={revisions.error} onRetry={revisions.retry} /> : <SkeletonRows rows={4} />}</PageColumn>
            </div>
        )
    }

    const held = heldBrainSkillRevision(revisions.data)
    const byline = (revision: BrainSkillRevision) => {
        if (revision.author) return authorLabel(revision.author)
        return revision.kind === 'outside' ? t('skills.history.outside') : t('filing.unknownAuthor')
    }
    const versions: BrainHistoryVersion[] = revisions.data.map(revision => ({
        id: revision.id,
        createdAt: revision.createdAt,
        byline: byline(revision),
        badge: revision.kind === 'outside' ? t('skills.history.undone') : undefined,
    }))

    const restore = async (revisionId: string) => {
        const result = await revertBrainSkillAction(skill.slug, revisionId, held?.hash)
        if (!result.ok) {
            toast.error(errorText(result))
            setReads(count => count + 1)
            return
        }
        onRestored(result.skill)
        onBack()
    }

    return (
        <BrainHistory
            crumbs={crumbs}
            backLabel={t('skills.history.back')}
            versions={versions}
            currentId={held?.id ?? null}
            previewScope={`skill:${skill.slug}`}
            readPreview={revisionId => readBrainSkillRevisionAction(skill.slug, revisionId)}
            renderPreview={version =>
                version.restorable ? (
                    <>
                        <h1 className="text-[2rem] font-semibold leading-tight tracking-tight break-words">{skill.name}</h1>
                        {version.description && <p className="mt-2 text-sm text-muted-foreground">{version.description}</p>}
                        {version.files.length > 0 && (
                            <div className="mt-4 flex flex-wrap gap-1.5">
                                {version.files.map(file => (
                                    <code key={file} className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                                        {file}
                                    </code>
                                ))}
                            </div>
                        )}
                        <Markdown content={version.body} className="mt-6" />
                    </>
                ) : (
                    <p className="text-sm text-muted-foreground">{t('skills.history.removed')}</p>
                )
            }
            canRestore={version => version.restorable}
            restoreRefusal={canApprove ? undefined : tErrors('missingPermission')}
            restoreDescription={t('skills.history.restoreDescription')}
            emptyLabel={t('skills.history.empty')}
            onBack={onBack}
            onRestore={restore}
        />
    )
}
