'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'

import { EditMessageField } from './EditMessageField'

// The bubble of the message turned into a field.
export function InlineMessageEditor({ initial, onSave, onCancel }: { initial: string; onSave: (text: string) => void; onCancel: () => void }) {
    const t = useTranslations('chat.messageActions')
    const [value, setValue] = useState(initial)
    const unchanged = !value.trim() || value.trim() === initial.trim()
    const save = () => {
        if (!unchanged) onSave(value)
    }
    return (
        <div data-message-editor="" className="ms-auto flex w-full max-w-[95%] md:max-w-full flex-col gap-2 rounded-2xl border border-border bg-background p-2 shadow-sm ring-2 ring-ring/20">
            <EditMessageField value={value} label={t('edit')} onChange={setValue} onSave={save} onCancel={onCancel} className="field-sizing-content max-h-60 min-h-10 w-full resize-none bg-transparent px-1.5 py-1 text-sm outline-none" />
            <div className="flex flex-wrap items-center justify-end gap-2">
                <p className="me-auto px-1.5 text-muted-foreground text-xs">{t('editHint')}</p>
                <Button variant="ghost" size="sm" onClick={onCancel}>
                    {t('cancel')}
                </Button>
                <Button size="sm" onClick={save} disabled={unchanged}>
                    {t('send')}
                </Button>
            </div>
        </div>
    )
}
