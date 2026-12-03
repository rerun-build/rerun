'use client'

import type { WorkspaceSettings } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { cn } from '@/lib/utils'

import { AccessEditor, AccessEditorSkeleton } from './AccessEditor'
import { Heading, Page } from './parts'
import type { ConsoleResult, WriteBlock } from './types'
import { useBlockReason } from './useBlockReason'
import { useUnsavedGuard } from './useUnsavedGuard'

type AccessViewProps = {
    // What is saved. The view starts again from it when it changes.
    settings: WorkspaceSettings
    block: WriteBlock | null
    onSave: (settings: WorkspaceSettings) => Promise<ConsoleResult>
}

// The organization's defaults: what a new workspace lets its client do, and every workspace that has no
// settings of its own.
export function AccessView({ settings: saved, block, onSave }: AccessViewProps) {
    const t = useTranslations('organization.access')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const blockReason = useBlockReason(block)
    const [draft, setDraft] = useState(saved)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const savedKey = JSON.stringify(saved)
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setDraft(saved)
    }
    const dirty = JSON.stringify(draft) !== savedKey
    const guard = useUnsavedGuard(dirty)

    async function save() {
        setSaving(true)
        setError(null)
        const result = await onSave(draft)
        setSaving(false)
        if (!result.ok) setError(errorText(result))
    }

    return (
        <>
            <Page
                width="max-w-3xl"
                footer={
                    dirty && (
                        <div className="shrink-0 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">
                            <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-8">
                                <p className={cn('min-w-0 flex-1 basis-40 text-sm', error ? 'text-destructive' : 'text-muted-foreground')}>{error ?? t('unsaved')}</p>
                                <div className="flex items-center gap-2">
                                    <Button variant="ghost" disabled={saving} onClick={() => setDraft(saved)}>
                                        {t('discard')}
                                    </Button>
                                    <Button loading={saving} onClick={save}>
                                        {tCommon('save')}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )
                }
            >
                <div className="space-y-8">
                    <div className="space-y-2">
                        <Heading
                            title={t('title')}
                            meta={blockReason}
                            actions={
                                <TooltipDisabledReason reason={blockReason}>
                                    <Button loading={saving} disabled={!!blockReason || !dirty} onClick={save}>
                                        {tCommon('save')}
                                    </Button>
                                </TooltipDisabledReason>
                            }
                        />
                        <p className="text-sm text-muted-foreground">{t('hint')}</p>
                    </div>
                    <AccessEditor value={draft.features} onChange={features => setDraft({ ...draft, features })} disabledReason={blockReason} />
                </div>
            </Page>
            <ConfirmDialog open={guard.asking} onOpenChange={open => !open && guard.stay()} title={t('leave.title')} description={t('leave.description')} confirmLabel={t('leave.confirm')} cancelLabel={t('leave.stay')} onConfirm={guard.leave} />
        </>
    )
}

export function AccessSkeleton() {
    const t = useTranslations('organization.access')
    return (
        <Page width="max-w-3xl">
            <div className="space-y-8">
                <div className="space-y-2">
                    <Heading title={t('title')} />
                    <p className="text-sm text-muted-foreground">{t('hint')}</p>
                </div>
                <AccessEditorSkeleton />
            </div>
        </Page>
    )
}
