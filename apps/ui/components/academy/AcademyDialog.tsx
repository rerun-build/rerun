'use client'

import { listAcademyGuidesAction } from '@/app/api/_actions/academy.actions'
import { useBrand } from '@/components/brand/BrandProvider'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelSteps } from '@/components/ui/panel-steps'
import { Skeleton } from '@/components/ui/skeleton'
import { ExternalLinkIcon, GraduationCapIcon } from '@/lib/icons'
import { formatClock } from '@rerun/i18n/format'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { landingUrl } from '@/lib/site'
import { useAcademyStore } from '@/stores/academy.store'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import type { AcademyGuide } from './academy'
import { AcademyPlayer } from './AcademyPlayer'
import { AcademyThumbnail } from './AcademyThumbnail'

// The Help menu's dialog, fed from the Academy the landing shows too. The guides are read on every
// opening: a video published meanwhile shows up without a reload.
export function ToolbarAcademyDialog() {
    const t = useTranslations('layout.academy')
    const open = useAcademyStore(s => s.open)
    const setOpen = useAcademyStore(s => s.setOpen)
    const [guides, setGuides] = useState<AcademyGuide[] | null>(null)

    useEffect(() => {
        if (!open) return
        let current = true
        listAcademyGuidesAction()
            .then(next => {
                if (current) setGuides(next)
            })
            .catch(() => {
                if (!current) return
                toast.error(t('loadFailed'))
                setGuides([])
            })
        return () => {
            current = false
        }
    }, [open, t])

    return <AcademyDialog open={open} onOpenChange={setOpen} guides={guides} academyUrl={landingUrl('/academy')} />
}

// The list is grouped by topic; a guide opens as a sub-page of the same dialog, with its video, its
// summary and the guides that follow it. `guides` is null while they load.
function AcademyDialog({ open, onOpenChange, guides, academyUrl }: { open: boolean; onOpenChange: (open: boolean) => void; guides: AcademyGuide[] | null; academyUrl: string }) {
    const t = useTranslations('layout.academy')
    const brand = useBrand()
    const [selected, setSelected] = useState<AcademyGuide | null>(null)
    const topics = [...new Set((guides ?? []).map(guide => guide.topic))]

    return (
        <Dialog
            open={open}
            onOpenChange={next => {
                onOpenChange(next)
                if (!next) setSelected(null)
            }}
        >
            <PanelDialogContent className="sm:max-w-3xl">
                <DialogHeaderBar
                    icon={GraduationCapIcon}
                    page={{ key: selected?.slug ?? 'list', depth: selected ? 1 : 0 }}
                    onBack={selected ? () => setSelected(null) : undefined}
                    backLabel={t('title', { brand: brand.name })}
                    title={selected ? selected.title : t('title', { brand: brand.name })}
                    description={selected ? t('meta', { topic: selected.topic, duration: formatClock(selected.durationSeconds * 1000) }) : t('description')}
                    actions={
                        <Button variant="ghost" size="sm" asChild className="max-sm:hidden">
                            <a href={selected ? selected.pageUrl : academyUrl} target="_blank" rel="noopener noreferrer">
                                {selected ? t('readGuide') : t('openOnSite')}
                                <ExternalLinkIcon className="size-3.5" />
                            </a>
                        </Button>
                    }
                />
                <PanelSteps stepKey={selected?.slug ?? 'list'} depth={selected ? 1 : 0}>
                    <ScrollFade className="min-h-0 flex-1">
                        {selected ? (
                            <GuidePage key={selected.slug} guide={selected} guides={guides ?? []} onSelect={setSelected} />
                        ) : guides === null ? (
                            <GuideGridSkeleton />
                        ) : guides.length === 0 ? (
                            <EmptyState icon={GraduationCapIcon} title={t('empty')} className="min-h-64" />
                        ) : (
                            <div className="flex flex-col gap-6 p-4">
                                {topics.map(topic => (
                                    <section key={topic} className="flex flex-col gap-3">
                                        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{topic}</h3>
                                        <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 md:grid-cols-3">
                                            {guides
                                                .filter(guide => guide.topic === topic)
                                                .map(guide => (
                                                    <GuideTile key={guide.slug} guide={guide} onSelect={setSelected} />
                                                ))}
                                        </div>
                                    </section>
                                ))}
                            </div>
                        )}
                    </ScrollFade>
                </PanelSteps>
            </PanelDialogContent>
        </Dialog>
    )
}

function GuideTile({ guide, onSelect }: { guide: AcademyGuide; onSelect: (guide: AcademyGuide) => void }) {
    return (
        <button type="button" onClick={() => onSelect(guide)} className="group flex min-w-0 flex-col gap-2 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <AcademyThumbnail guide={guide} />
            <span className="line-clamp-2 text-sm text-foreground">{guide.title}</span>
        </button>
    )
}

function GuidePage({ guide, guides, onSelect }: { guide: AcademyGuide; guides: AcademyGuide[]; onSelect: (guide: AcademyGuide) => void }) {
    const t = useTranslations('layout.academy')
    const next = guides.filter(other => other.slug !== guide.slug).slice(0, 3)

    return (
        <div className="flex flex-col gap-5 p-4">
            <AcademyPlayer guide={guide} />
            <p className="text-sm text-muted-foreground">{guide.summary}</p>
            <Button variant="outline" size="sm" asChild className="self-start sm:hidden">
                <a href={guide.pageUrl} target="_blank" rel="noopener noreferrer">
                    {t('readGuide')}
                    <ExternalLinkIcon className="size-3.5" />
                </a>
            </Button>
            {next.length > 0 && (
                <section className="flex flex-col gap-2 border-t pt-4">
                    <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t('next')}</h3>
                    {next.map(other => (
                        <button key={other.slug} type="button" onClick={() => onSelect(other)} className="group flex items-center gap-3 rounded-lg p-1.5 text-start hover:bg-muted/60">
                            <AcademyThumbnail guide={other} size="sm" className="w-24 shrink-0" />
                            <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="line-clamp-2 text-sm text-foreground">{other.title}</span>
                                <span className="text-xs text-muted-foreground">{t('meta', { topic: other.topic, duration: formatClock(other.durationSeconds * 1000) })}</span>
                            </span>
                        </button>
                    ))}
                </section>
            )}
        </div>
    )
}

function GuideGridSkeleton() {
    return (
        <div className="flex flex-col gap-3 p-4">
            <Skeleton className="h-3 w-24" />
            <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 md:grid-cols-3">
                {Array.from({ length: 3 }, (_, index) => (
                    <div key={index} className="flex flex-col gap-2">
                        <Skeleton className="aspect-video w-full rounded-lg" />
                        <Skeleton className="h-4 w-4/5" />
                        <Skeleton className="h-4 w-1/2" />
                    </div>
                ))}
            </div>
        </div>
    )
}
