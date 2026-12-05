'use client'

import { formatList } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelDeleteButton } from '@/components/ui/panel-editor'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { KeyIcon, PencilIcon } from '@/lib/icons'
import type { AgentVariableItem } from '@/lib/services/agent-variables'
import { cn } from '@/lib/utils'

type AgentVariablesProps = {
    variables: AgentVariableItem[]
    onReplace: (name: string, value: string) => Promise<string | null>
    onRemove: (name: string) => Promise<string | null>
    disabledReason?: string
}

function ReplaceField({ name, onSubmit, onCancel }: { name: string; onSubmit: (value: string) => Promise<string | null>; onCancel: () => void }) {
    const t = useTranslations('agent.agentVariables')
    const [value, setValue] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const submit = async () => {
        if (!value.trim()) return
        setBusy(true)
        setError(null)
        const failure = await onSubmit(value)
        setBusy(false)
        if (failure) setError(failure)
        else setValue('')
    }

    return (
        <div className="flex flex-col gap-2">
            <Input
                autoFocus
                type="password"
                autoComplete="off"
                aria-label={t('replaceLabel', { name })}
                value={value}
                onChange={e => setValue(e.target.value)}
                onKeyDown={e => {
                    if (e.key === 'Enter') submit()
                    if (e.key === 'Escape') onCancel()
                }}
                placeholder={t('placeholder')}
                helperText={t('replaceHelper')}
                className="h-8 font-mono text-sm"
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex items-center justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
                    {t('cancel')}
                </Button>
                <Button size="sm" loading={busy} disabled={!value.trim()} onClick={submit}>
                    {t('save')}
                </Button>
            </div>
        </div>
    )
}

// The keys of a coworker's .env, names only: a pencil opens the field under its row, the bin erases it from the machine.
export function AgentVariables({ variables, onReplace, onRemove, disabledReason }: AgentVariablesProps) {
    const t = useTranslations('agent.agentVariables')
    const locale = useLocale()
    const [editing, setEditing] = useState<string | null>(null)
    const [removing, setRemoving] = useState<string | null>(null)
    const [deleting, setDeleting] = useState<string | null>(null)
    const [removeError, setRemoveError] = useState<string | null>(null)

    // A key an app wrote belongs to its setup, like the app's server: changing it here would leave the
    // app listed as connected while it no longer works.
    const lockReason = (item: AgentVariableItem) => disabledReason ?? (item.app ? t('ownedByApp', { app: item.app }) : undefined)

    return (
        <Field label={t('title')} helperText={t('hint')}>
            {variables.length === 0 ? (
                <p className={cn(PANEL_CARD, 'px-3 py-2.5 text-xs text-muted-foreground')}>{t('empty')}</p>
            ) : (
                <div className={cn(PANEL_CARD, 'divide-y divide-border')}>
                    {variables.map(item => {
                        const reason = lockReason(item)
                        const busy = deleting === item.name
                        return (
                            <div key={item.name} className="flex flex-col gap-2 px-3 py-2">
                                <div className="flex items-center gap-2.5">
                                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background text-muted-foreground">
                                        <KeyIcon className="size-3.5" />
                                    </span>
                                    <div className="flex min-w-0 flex-1 flex-col">
                                        <span className="truncate font-mono text-xs font-medium">{item.name}</span>
                                        <span className="truncate text-[11px] text-muted-foreground">{item.usedBy.length > 0 ? t('usedBy', { names: formatList(item.usedBy, locale) }) : t('unused')}</span>
                                    </div>
                                    <TooltipDisabledReason reason={reason}>
                                        <TooltipLabeled label={t('replaceLabel', { name: item.name })}>
                                            <Button size="icon-sm" variant="ghost" aria-label={t('replaceLabel', { name: item.name })} disabled={reason !== undefined || busy} aria-expanded={editing === item.name} onClick={() => setEditing(current => (current === item.name ? null : item.name))}>
                                                <PencilIcon />
                                            </Button>
                                        </TooltipLabeled>
                                    </TooltipDisabledReason>
                                    <TooltipDisabledReason reason={reason}>
                                        <PanelDeleteButton label={t('removeLabel', { name: item.name })} confirm={false} busy={busy} disabled={reason !== undefined} onClick={() => setRemoving(item.name)} />
                                    </TooltipDisabledReason>
                                </div>
                                {editing === item.name && (
                                    <ReplaceField
                                        name={item.name}
                                        onCancel={() => setEditing(null)}
                                        onSubmit={async value => {
                                            const failure = await onReplace(item.name, value)
                                            if (!failure) setEditing(null)
                                            return failure
                                        }}
                                    />
                                )}
                            </div>
                        )
                    })}
                </div>
            )}
            {removeError && <p className="text-xs text-destructive">{removeError}</p>}
            {removing && (
                <ConfirmDialog
                    open
                    onOpenChange={open => !open && setRemoving(null)}
                    title={t('removeConfirm', { name: removing })}
                    description={t('removeDescription')}
                    confirmLabel={t('removeAction')}
                    onConfirm={() => {
                        const name = removing
                        setRemoveError(null)
                        setDeleting(name)
                        void onRemove(name)
                            .then(setRemoveError)
                            .finally(() => setDeleting(null))
                    }}
                />
            )}
        </Field>
    )
}
