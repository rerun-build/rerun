'use client'

import type { WorkspaceSettings } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { useErrorText } from '@/hooks/useErrorText'
import { UnsavedChangesBar } from '@rerun/ui/forms'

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

    const discard = () => {
        setDraft(saved)
        setError(null)
    }

    async function save() {
        setSaving(true)
        setError(null)
        const result = await onSave(draft)
        setSaving(false)
        if (!result.ok) setError(errorText(result))
    }

    return (
        <>
            <Page width="max-w-3xl">
                <div className="space-y-8">
                    <div className="space-y-2">
                        <Heading title={t('title')} meta={blockReason} />
                        <p className="text-sm text-muted-foreground">{t('hint')}</p>
                    </div>
                    <AccessEditor value={draft.features} onChange={features => setDraft({ ...draft, features })} disabledReason={blockReason} />
                </div>
                <UnsavedChangesBar dirty={dirty} saving={saving} error={error} disabledReason={blockReason} onSave={() => void save()} onDiscard={discard} />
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
