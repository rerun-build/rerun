'use client'

import { useEffect, useState } from 'react'

import { useKitTranslations } from '../locale'
import { Button } from '../primitives/button'
import { GlassStatus } from '../primitives/glass-status'
import { TooltipDisabledReason } from '../primitives/tooltip'
import { ActionBar } from './action-bar'

const SAVED_FOR_MS = 1600

/**
 * Floats across the bottom of a form that scrolls, only while it holds changes: what was edited can be
 * saved or thrown away, then it says it saved and leaves. Put it last inside the scrolling element.
 */
export function UnsavedChangesBar({
    dirty,
    saving = false,
    error,
    saveDisabled = false,
    disabledReason,
    form,
    onSave,
    onDiscard,
    className,
}: {
    dirty: boolean
    saving?: boolean
    error?: string | null
    saveDisabled?: boolean
    disabledReason?: string
    /** The id of the form the Save button submits, when the bar sits outside it. */
    form?: string
    /** Without it, Save submits the form around the bar. */
    onSave?: () => void
    onDiscard: () => void
    className?: string
}) {
    const t = useKitTranslations()
    const justSaved = useJustSaved(saving, error)
    const saved = justSaved && !dirty
    const status = error ? 'error' : saved ? 'saved' : 'unsaved'

    return (
        <ActionBar
            open={dirty || saved}
            className={className}
            statusKey={status}
            tone={error ? 'error' : saved ? 'strong' : 'muted'}
            status={
                <>
                    {saved && <GlassStatus size="xs" animated />}
                    {/* A refusal can be a sentence: it wraps rather than losing its end, even on a phone. */}
                    {error ? <span className="min-w-0 py-1 break-words">{error}</span> : <span className="truncate">{saved ? t('forms.unsavedChanges.saved') : t('forms.unsavedChanges.unsaved')}</span>}
                </>
            }
        >
            {!saved && (
                <>
                    <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>
                        {t('forms.unsavedChanges.discard')}
                    </Button>
                    <TooltipDisabledReason reason={disabledReason}>
                        <Button type={onSave ? 'button' : 'submit'} form={form} size="sm" loading={saving} disabled={saveDisabled || !!disabledReason} onClick={onSave}>
                            {t('forms.unsavedChanges.save')}
                        </Button>
                    </TooltipDisabledReason>
                </>
            )}
        </ActionBar>
    )
}

// True for a moment once a save went through: the bar says so before it leaves.
function useJustSaved(saving: boolean, error: string | null | undefined) {
    const [justSaved, setJustSaved] = useState(false)
    const [wasSaving, setWasSaving] = useState(saving)
    if (wasSaving !== saving) {
        setWasSaving(saving)
        setJustSaved(!saving && !error)
    }

    useEffect(() => {
        if (!justSaved) return
        const timer = setTimeout(() => setJustSaved(false), SAVED_FOR_MS)
        return () => clearTimeout(timer)
    }, [justSaved])

    return justSaved
}
