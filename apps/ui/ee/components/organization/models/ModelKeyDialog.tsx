'use client'

import { AI_PROFILE_NAME_MAX, type OrganizationModelKey } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'
import { KeyIcon } from '@/lib/icons'

import type { ConsoleResult } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'

// `key` is empty when only the name of a key already there changes.
type SaveModelKey = (input: { name: string; key: string }) => Promise<ConsoleResult>

type ModelKeyDialogProps = {
    open: boolean
    // The one changed; null adds one.
    modelKey: OrganizationModelKey | null
    onOpenChange: (open: boolean) => void
    onSave: SaveModelKey
}

export function ModelKeyDialog({ open, modelKey, onOpenChange, onSave }: ModelKeyDialogProps) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={open} onOpenChange={dialog.onOpenChange}>
            <DialogContent className="sm:max-w-md">{open && <ModelKeyForm key={modelKey?.id ?? 'new'} modelKey={modelKey} hold={dialog.hold} onSave={onSave} onClose={dialog.close} />}</DialogContent>
        </Dialog>
    )
}

function ModelKeyForm({ modelKey, hold, onSave, onClose }: Pick<ModelKeyDialogProps, 'modelKey' | 'onSave'> & { hold: Hold; onClose: () => void }) {
    const t = useTranslations('organization.models.keys')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const [name, setName] = useState(modelKey?.name ?? '')
    const [key, setKey] = useState('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const ready = !!name.trim() && (!!modelKey || !!key.trim())

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!ready || saving) return
        setSaving(true)
        setError(null)
        const result = await hold(() => onSave({ name: name.trim(), key: key.trim() }))
        setSaving(false)
        if (result.ok) onClose()
        else setError(errorText(result))
    }

    return (
        <form onSubmit={event => void submit(event)} className="contents">
            <DialogHeaderBar icon={KeyIcon} title={modelKey ? t('editTitle', { name: modelKey.name }) : t('addTitle')} description={t('dialogLine')} />
            <div className="space-y-4">
                <Field label={t('name')} htmlFor="model-key-name">
                    <Input id="model-key-name" autoFocus autoComplete="off" placeholder={t('namePlaceholder')} value={name} maxLength={AI_PROFILE_NAME_MAX} onChange={event => setName(event.target.value)} />
                </Field>
                <Field label={modelKey ? t('replace') : t('key')} htmlFor="model-key-secret" helperText={modelKey ? t('kept', { hint: modelKey.hint }) : undefined}>
                    <Input id="model-key-secret" type="password" autoComplete="off" placeholder="sk-or-v1-…" value={key} onChange={event => setKey(event.target.value)} />
                </Field>
                {error && (
                    <p role="alert" className="text-sm text-destructive">
                        {error}
                    </p>
                )}
            </div>
            <DialogFooter>
                <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button type="submit" loading={saving} disabled={!ready}>
                    {modelKey ? tCommon('save') : t('add')}
                </Button>
            </DialogFooter>
        </form>
    )
}
