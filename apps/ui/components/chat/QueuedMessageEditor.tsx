'use client'

import { useTranslations } from 'next-intl'
import { useState, type RefObject } from 'react'

import { EditMessageField } from '@/components/chat/message-actions/EditMessageField'
import { Button } from '@/components/ui/button'
import { queuedPreview } from '@/lib/chat/queued-message'
import { PaperclipIcon } from '@/lib/icons'
import { editableText } from '@rerun/contracts'

type QueuedMessageEditorProps = {
    /** The waiting message as it would be sent, markers included. */
    text: string
    /** Nothing holds the conversation any more: saved, the message leaves at once. */
    leavesOnSave: boolean
    /** The words so far, for a field that comes back after a question took the composer's place. */
    draftRef?: RefObject<string | null>
    onSave: (text: string) => void
    onCancel: () => void
}

// The line of a waiting message turned into a field, as the bubble of a sent one is
// (InlineMessageEditor).
export function QueuedMessageEditor({ text, leavesOnSave, draftRef, onSave, onCancel }: QueuedMessageEditorProps) {
    const t = useTranslations('chat.queued')
    const editable = editableText(text)
    // eslint-disable-next-line react-hooks/refs -- read once, as the field opens
    const [value, setValue] = useState(() => draftRef?.current ?? editable?.text ?? '')
    const { attachments } = queuedPreview(text)
    const empty = !value.trim() && attachments.length === 0
    const save = () => {
        if (editable && !empty) onSave(editable.rebuild(value))
    }

    return (
        <div className="my-0.5 flex flex-col gap-1 rounded-md border border-input bg-background p-1.5 transition-colors focus-within:border-ring">
            <EditMessageField
                rows={1}
                value={value}
                label={t('editLabel')}
                onChange={next => {
                    setValue(next)
                    if (draftRef) draftRef.current = next
                }}
                onSave={save}
                onCancel={onCancel}
                className="field-sizing-content max-h-40 w-full resize-none bg-transparent px-1 py-0.5 text-base outline-none md:text-sm"
            />
            <div className="flex min-w-0 items-center gap-1.5">
                <span className="flex min-w-0 flex-1 items-center gap-1 px-1 text-muted-foreground text-xs" title={attachments.join(', ') || undefined}>
                    {attachments.length > 0 && (
                        <>
                            <PaperclipIcon className="size-3 shrink-0" />
                            <span className="truncate">{attachments.join(', ')}</span>
                        </>
                    )}
                </span>
                <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
                    {t('cancel')}
                </Button>
                <Button type="button" size="xs" onClick={save} disabled={empty}>
                    {leavesOnSave ? t('send') : t('save')}
                </Button>
            </div>
        </div>
    )
}
