'use client'

import { VAULT_ACCOUNT_LABEL_MAX } from '@rerun/contracts'
import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { Group } from '@/components/connections/AiProvidersPanel'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelList, PanelScroller } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'

type Props = {
    app: string
    icon: ReactNode
    // What the field opens on: the name the sign-in reported (an email), else "Gmail 2".
    suggestion: string
    reported?: string
    // The names of the app's other accounts, which this one must not repeat.
    others: string[]
    onSave: (name: string) => Promise<void>
    // What else is set once the account is connected, under its name: the folders a Google Drive is held to.
    children?: ReactNode
    // Why that setting keeps the account from being saved yet.
    blockedReason?: string
}

// A connected account is named before anything else, so two accounts of one app never look alike in
// the Vault nor in a coworker's apps.
export function VaultNameAccount({ app, icon, suggestion, reported, others, onSave, children, blockedReason }: Props) {
    const t = useTranslations('vault.naming')
    const [name, setName] = useState(suggestion)
    const [saving, setSaving] = useState(false)
    const trimmed = name.trim()
    const taken = (candidate: string) => others.some(other => other.toLowerCase() === candidate.toLowerCase())
    const reason = !trimmed ? t('required') : taken(trimmed) ? t('taken', { app }) : blockedReason
    const ideas = [...new Set([reported, t('work'), t('personal')].filter((idea): idea is string => !!idea && idea !== trimmed && !taken(idea)))]

    const save = async () => {
        if (reason || saving) return
        setSaving(true)
        await onSave(trimmed)
        setSaving(false)
    }

    const field = (
        <Input
            id="vault-account-name"
            autoFocus
            value={name}
            maxLength={VAULT_ACCOUNT_LABEL_MAX}
            aria-label={t('label')}
            onFocus={event => event.currentTarget.select()}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => event.key === 'Enter' && !event.nativeEvent.isComposing && void save()}
        />
    )
    const saveButton = (
        <TooltipDisabledReason reason={reason}>
            <Button size="sm" loading={saving} disabled={!!reason} onClick={() => void save()}>
                {t('save')}
            </Button>
        </TooltipDisabledReason>
    )
    const chips = ideas.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
            {ideas.map(idea => (
                <Button key={idea} size="xs" variant="outline" className="max-w-full" onClick={() => setName(idea)}>
                    <span className="truncate">{idea}</span>
                </Button>
            ))}
        </div>
    )

    return (
        <div className="flex h-full flex-col">
            <PanelScroller className="space-y-5 p-4">
                <Field label={t('label')} helperText={t('hint', { app })} htmlFor="vault-account-name">
                    {field}
                </Field>
                {chips}
                {children}
                {others.length > 0 && (
                    <Group title={t('others', { app })}>
                        <PanelList>
                            {others.map(other => (
                                <PanelRow key={other} leading={icon} title={other} />
                            ))}
                        </PanelList>
                    </Group>
                )}
            </PanelScroller>
            <div className="flex justify-end border-t p-3">{saveButton}</div>
        </div>
    )
}
