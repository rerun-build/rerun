'use client'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { DOCUMENT_CLASS } from '@/components/published/viewers/document-class'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { useUnloadWarning } from '@/hooks/useUnloadWarning'
import { Loader2Icon, FileTextIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { Markdown } from '@rerun/ui/markdown'
import { Appear } from '@rerun/ui/motion'
import { RichTextEditor } from '@rerun/ui/rich-text-editor'
import { useTranslations } from 'next-intl'
import { useCallback, useState, type ReactNode } from 'react'

type MarkdownEditorDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    initialValue: string
    title: string
    description?: string
    hint?: string
    closeLabel?: string
    submitLabel?: string
    submitIcon?: ReactNode
    submitting?: boolean
    // `source` edits the text as it is written: the rich editor rewrites what it does not know (tables, tags,
    // line breaks), which a prompt cannot afford. `read` shows it laid out, and closing hands nothing back.
    mode?: 'rich' | 'source' | 'read'
    maxLength?: number
    onClose?: (markdown: string) => void
    onSubmit?: (markdown: string) => void
    // The editor itself saves: it closes once the text is written, stays open with the error answered
    // otherwise, and asks before an edited text is thrown away.
    onSave?: (markdown: string) => Promise<string | null>
    // Why an emptied text cannot be saved. Left out, saving it empty is allowed.
    emptyReason?: string
}

/**
 * Long-form markdown editor. The caller remounts it with a fresh `key` on every open, so the
 * initial value is read once at mount and no reset effect is needed.
 */
export function MarkdownEditorDialog({
    open,
    onOpenChange,
    initialValue,
    title,
    description,
    hint,
    closeLabel,
    submitLabel,
    submitIcon,
    submitting,
    mode = 'rich',
    maxLength,
    onClose,
    onSubmit,
    onSave,
    emptyReason,
}: MarkdownEditorDialogProps) {
    const t = useTranslations('ui.markdown')
    const tEditor = useTranslations('files.editor')
    const errorText = useErrorText()
    const [markdown, setMarkdown] = useState(initialValue)
    // TipTap normalizes whatever text it is given, so the first markdown it emits is the untouched
    // baseline. Comparing against it lets us hand back the original text when nothing was edited,
    // rather than a round-tripped version with re-escaped characters and merged soft breaks.
    const [baseline, setBaseline] = useState<string | null>(null)

    const text = markdown === baseline ? initialValue : markdown

    const handleChange = useCallback((next: string) => {
        setBaseline(current => current ?? next)
        setMarkdown(next)
    }, [])

    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [confirmingDiscard, setConfirmingDiscard] = useState(false)
    const unsaved = open && !!onSave && text !== initialValue
    useUnloadWarning(unsaved)
    const unsavableReason = !unsaved ? tEditor('noChanges') : text.trim() ? undefined : emptyReason

    const handleOpenChange = useCallback(
        (next: boolean) => {
            if (!next) {
                if (saving) return
                if (unsaved) return setConfirmingDiscard(true)
                if (mode !== 'read') onClose?.(text)
            }
            onOpenChange(next)
        },
        [onClose, onOpenChange, mode, text, saving, unsaved]
    )

    const handleSave = async () => {
        if (!onSave) return
        setSaving(true)
        setError(null)
        const refused = await onSave(text).catch((err: unknown) => errorText(err instanceof RefusalError ? err.refusal : {}))
        setSaving(false)
        if (refused) setError(refused)
        else onOpenChange(false)
    }

    const handleSubmit = useCallback(() => {
        if (!onSubmit || !text.trim() || submitting) return
        onSubmit(text)
    }, [text, submitting, onSubmit])

    return (
        <Dialog open={open} dismissible={!unsaved} onOpenChange={handleOpenChange}>
            {/* Radix focuses the content wrapper on open, which would undo the editor's autofocus. */}
            <DialogContent className="sm:max-w-3xl" onOpenAutoFocus={mode === 'read' ? undefined : e => e.preventDefault()}>
                <DialogHeaderBar icon={FileTextIcon} title={title} description={description} />
                {mode === 'read' ? (
                    <Markdown content={initialValue} className={cn(DOCUMENT_CLASS, 'max-h-[60vh] overflow-y-auto')} />
                ) : mode === 'source' ? (
                    <Textarea autoFocus aria-label={title} value={markdown} maxLength={maxLength} readOnly={saving} onChange={e => setMarkdown(e.target.value)} className="max-h-[60vh] min-h-[35vh] resize-none overflow-y-auto font-mono sm:min-h-[45vh] md:text-xs" />
                ) : (
                    <RichTextEditor
                        autoFocus
                        contentClassName="max-h-[60vh] min-h-[35vh] overflow-y-auto sm:min-h-[45vh]"
                        value={markdown}
                        onChange={handleChange}
                        onSubmitShortcut={onSubmit ? handleSubmit : undefined}
                    />
                )}
                <Appear show={!!error} preset="fade">
                    <p role="alert" className="text-xs wrap-anywhere text-destructive">
                        {error}
                    </p>
                </Appear>
                <DialogFooter className="sm:items-center">
                    {hint && <span className="hidden text-xs text-muted-foreground sm:me-auto sm:inline">{hint}</span>}
                    <Button type="button" variant={submitLabel || onSave ? 'outline' : 'default'} disabled={saving} onClick={() => handleOpenChange(false)}>
                        {closeLabel ?? (onSave ? tEditor('cancel') : t('done'))}
                    </Button>
                    {submitLabel && (
                        <Button type="button" onClick={handleSubmit} disabled={!markdown.trim() || submitting}>
                            {submitting ? <Loader2Icon className="size-4 animate-spin" /> : submitIcon}
                            {submitLabel}
                        </Button>
                    )}
                    {onSave && (
                        <TooltipDisabledReason reason={unsavableReason}>
                            <Button type="button" className="max-sm:w-full" loading={saving} disabled={!!unsavableReason} onClick={() => void handleSave()}>
                                {tEditor('save')}
                            </Button>
                        </TooltipDisabledReason>
                    )}
                </DialogFooter>
            </DialogContent>
            {confirmingDiscard && (
                <ConfirmDialog
                    open
                    onOpenChange={setConfirmingDiscard}
                    title={tEditor('discardTitle')}
                    confirmLabel={tEditor('discard')}
                    cancelLabel={tEditor('keepEditing')}
                    onConfirm={() => {
                        setConfirmingDiscard(false)
                        onOpenChange(false)
                    }}
                />
            )}
        </Dialog>
    )
}
