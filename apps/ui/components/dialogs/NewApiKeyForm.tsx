'use client'

import { Input } from '@/components/ui/input'
import { accessOf, CUSTOM_KEY_START, grantsNothing, KeyAccessPicker, type KeyAccessType } from './KeyAccessPicker'
import type { ApiKeyAccess, ToolAccess } from '@/lib/mcp/key-access'
import { CreateBar } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import { useId, useState } from 'react'

export function NewApiKeyForm({ disabledReason, onCancel, onCreate }: { disabledReason?: string; onCancel: () => void; onCreate: (name: string, access: ApiKeyAccess) => Promise<void> }) {
    const t = useTranslations('dialogs.apiKeys')
    const [name, setName] = useState('')
    const [type, setType] = useState<KeyAccessType>('read_only')
    const [levels, setLevels] = useState<ToolAccess>(CUSTOM_KEY_START)
    const [creating, setCreating] = useState(false)
    const nameId = useId()

    const reason = disabledReason ?? (grantsNothing(type, levels) ? t('newKey.grantsNothing') : undefined)
    const blocked = !name.trim() || creating || !!reason

    const create = async () => {
        if (blocked) return
        setCreating(true)
        await onCreate(name.trim(), accessOf(type, levels))
        setCreating(false)
    }

    return (
        <form
            className="flex flex-1 flex-col"
            onSubmit={event => {
                event.preventDefault()
                create()
            }}
        >
            <div className="flex flex-col gap-4 p-4">
                <Input id={nameId} label={t('newKey.name')} placeholder={t('newKey.namePlaceholder')} value={name} onChange={event => setName(event.target.value)} autoFocus />

                <KeyAccessPicker type={type} onTypeChange={setType} levels={levels} onLevelsChange={setLevels} />
            </div>

            <CreateBar missing={name.trim() ? [] : [t('newKey.name')]} disabledReason={reason} creating={creating} createLabel={t('newKey.create')} onCancel={onCancel} />
        </form>
    )
}
