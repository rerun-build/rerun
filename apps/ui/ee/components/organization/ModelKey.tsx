'use client'

import type { ModelKeyState } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { TriangleAlertIcon } from '@/lib/icons'

type ModelKeyProps = {
    // The organization's key, or the one of a single workspace.
    scope: 'organization' | 'workspace'
    state: ModelKeyState
    disabledReason?: string
    saving: 'key' | 'remove' | null
    // Whether the key was kept: a refused one stays in the field to be corrected.
    onSave: (key: string) => Promise<boolean>
    onRemove: () => void
}

// An OpenRouter key: the last 4 characters of the one in place, a field for a new one, and why
// OpenRouter refuses it when it does. The key itself never comes back from the hub.
export function ModelKey({ scope, state, disabledReason, saving, onSave, onRemove }: ModelKeyProps) {
    const t = useTranslations(`organization.models.key.${scope}`)
    const tKey = useTranslations('organization.models.key')
    const [key, setKey] = useState('')
    const [confirmingRemoval, setConfirmingRemoval] = useState(false)
    const id = `model-key-${scope}`

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!key.trim()) return
        if (await onSave(key.trim())) setKey('')
    }

    return (
        <form onSubmit={event => void submit(event)} className="space-y-3">
            {state.error && (
                <Alert variant="warning" animated={false} glow={false}>
                    <TriangleAlertIcon />
                    <AlertDescription>{t(state.error === 'out_of_funds' ? 'outOfFunds' : 'refused')}</AlertDescription>
                </Alert>
            )}
            {state.hint && <p className="text-sm text-muted-foreground">{tKey('current', { hint: state.hint })}</p>}
            <Field label={state.hint ? tKey('replace') : tKey('label')} htmlFor={id} helperText={t('helper')}>
                <Input id={id} type="password" autoComplete="off" placeholder="sk-or-v1-…" value={key} disabled={!!disabledReason} onChange={event => setKey(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
                <TooltipDisabledReason reason={disabledReason}>
                    <Button type="submit" variant="outline" loading={saving === 'key'} disabled={!!disabledReason || !key.trim() || saving !== null}>
                        {tKey('save')}
                    </Button>
                </TooltipDisabledReason>
                {state.hint && (
                    <TooltipDisabledReason reason={disabledReason}>
                        <Button type="button" variant="ghost" loading={saving === 'remove'} disabled={!!disabledReason} onClick={() => setConfirmingRemoval(true)}>
                            {tKey('remove')}
                        </Button>
                    </TooltipDisabledReason>
                )}
            </div>
            <ConfirmDialog open={confirmingRemoval} onOpenChange={setConfirmingRemoval} title={t('removeConfirm.title')} description={t('removeConfirm.description')} confirmLabel={tKey('remove')} onConfirm={onRemove} />
        </form>
    )
}
