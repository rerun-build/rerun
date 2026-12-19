'use client'

import { PageColumn } from '@/components/brain/BrainPageParts'
import { BrainTopBar, type BrainCrumb } from '@/components/brain/BrainTopBar'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useActionRead } from '@/hooks/useActionRead'
import { ArrowLeftIcon } from '@/lib/icons'
import { fullDateTime, shortRelativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { AnimatedList, AnimatedListItem, Appear } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useState, type ReactNode } from 'react'

// One line of the list of versions: when, who, and a word when it is not an ordinary change.
export type BrainHistoryVersion = { id: string; createdAt: string; byline: string; badge?: string }

type BrainHistoryProps<T> = {
    crumbs: BrainCrumb[]
    backLabel: string
    versions: BrainHistoryVersion[]
    // The version the item holds now, which has nothing to restore.
    currentId: string | null
    // Tells two items apart in the cache of previews.
    previewScope: string
    readPreview: (versionId: string) => Promise<T | null>
    renderPreview: (data: T) => ReactNode
    restoreDescription: string
    canRestore?: (data: T) => boolean
    restoreRefusal?: string
    emptyLabel: string
    onBack: () => void
    onRestore: (versionId: string) => Promise<void>
}

function PreviewSkeleton() {
    return (
        <PageColumn>
            <Skeleton className="h-8 w-1/2" />
            <div className="mt-8 space-y-3">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-5/6" />
                <Skeleton className="h-3 w-2/3" />
            </div>
        </PageColumn>
    )
}

// Every version of an item of the Brain, newest first, as Notion lays its history out: what it said on
// the left, who changed it and when on the right.
export function BrainHistory<T>({ crumbs, backLabel, versions, currentId, previewScope, readPreview, renderPreview, restoreDescription, canRestore, restoreRefusal, emptyLabel, onBack, onRestore }: BrainHistoryProps<T>) {
    const t = useTranslations('brain')
    const locale = useLocale()
    const [selectedId, setSelectedId] = useState<string | null>(versions[0]?.id ?? null)
    const [restoring, setRestoring] = useState(false)

    const selected = versions.find(version => version.id === selectedId) ?? null
    const isCurrent = selected !== null && selected.id === currentId

    // A version the engine cannot give back is said, never shown as empty.
    const preview = useActionRead(selectedId ? `${previewScope}:${selectedId}` : null, async () => {
        const found = selectedId ? await readPreview(selectedId) : null
        if (found === null) throw new Error('revision unreadable')
        return found
    })
    const restorable = preview.data !== undefined && (canRestore?.(preview.data) ?? true)

    // Escape steps back to the item rather than closing the whole Brain.
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || document.querySelector('[role="alertdialog"]')) return
            event.preventDefault()
            onBack()
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    }, [onBack])

    const restore = async () => {
        if (!selected) return
        setRestoring(true)
        await onRestore(selected.id)
        setRestoring(false)
    }

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <BrainTopBar crumbs={crumbs}>
                <Button size="sm" variant="ghost" onClick={onBack}>
                    <ArrowLeftIcon /> {backLabel}
                </Button>
            </BrainTopBar>

            <div className="flex min-h-0 flex-1 border-t border-border max-sm:flex-col-reverse">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {selected && (
                        <div className="flex items-center gap-2 border-b border-border px-4 py-2 text-sm">
                            <span className="min-w-0 flex-1 truncate text-muted-foreground">{isCurrent ? t('history.current') : t('history.versionFrom', { date: fullDateTime(selected.createdAt, locale) })}</span>
                            {!isCurrent && restorable && restoreRefusal !== undefined && (
                                <TooltipDisabledReason reason={restoreRefusal}>
                                    <Button size="xs" disabled>
                                        {t('history.restoreThis')}
                                    </Button>
                                </TooltipDisabledReason>
                            )}
                            {!isCurrent && restorable && restoreRefusal === undefined && (
                                <ConfirmDialog
                                    title={t('history.restoreTitle')}
                                    description={restoreDescription}
                                    confirmLabel={t('history.restore')}
                                    confirmVariant="default"
                                    pending={restoring}
                                    onConfirm={() => void restore()}
                                >
                                    <Button size="xs">{t('history.restoreThis')}</Button>
                                </ConfirmDialog>
                            )}
                        </div>
                    )}
                    <div className="min-h-0 flex-1 overflow-y-auto">
                        {!selected ? (
                            <p className="p-6 text-sm text-muted-foreground">{emptyLabel}</p>
                        ) : preview.error ? (
                            <PageColumn>
                                <ReadError error={preview.error} onRetry={preview.retry} />
                            </PageColumn>
                        ) : preview.data === undefined ? (
                            <PreviewSkeleton />
                        ) : (
                            <Appear key={selected.id} preset="fade">
                                <PageColumn>{renderPreview(preview.data)}</PageColumn>
                            </Appear>
                        )}
                    </div>
                </div>

                <aside aria-label={t('history.versions')} className="flex min-h-0 shrink-0 flex-col border-border sm:w-64 sm:border-s max-sm:max-h-48 max-sm:border-b">
                    <p className="px-4 pb-1 pt-3 text-[11px] font-medium text-muted-foreground/80">{t('history.versions')}</p>
                    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                        <AnimatedList>
                            {versions.map(version => (
                                <AnimatedListItem key={version.id}>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedId(version.id)}
                                        className={cn('block w-full rounded-md px-2 py-1.5 text-start transition-colors ease-standard duration-(--motion-fast)', version.id === selectedId ? 'bg-accent' : 'hover:bg-accent/60')}
                                    >
                                        <span className="flex items-center gap-1.5">
                                            <span className="text-sm font-medium" title={fullDateTime(version.createdAt, locale)}>
                                                {version.id === currentId ? t('history.currentShort') : shortRelativeTime(version.createdAt, locale)}
                                            </span>
                                            {version.badge && (
                                                <Badge size="xs" tone="neutral" glow={false}>
                                                    {version.badge}
                                                </Badge>
                                            )}
                                        </span>
                                        <span className="block truncate text-xs text-muted-foreground">{version.byline}</span>
                                    </button>
                                </AnimatedListItem>
                            ))}
                        </AnimatedList>
                    </div>
                </aside>
            </div>
        </div>
    )
}
