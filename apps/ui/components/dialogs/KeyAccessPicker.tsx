'use client'

import { KeyToolGroups } from '@/components/dialogs/KeyToolGroups'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { everyGroupOn, opensNothing, type ApiKeyAccess, type ToolAccess } from '@/lib/mcp/key-access'
import { useTranslations } from 'next-intl'

export type KeyAccessType = ApiKeyAccess['type']

const KEY_TYPES: readonly KeyAccessType[] = ['read_only', 'full', 'custom']

// A custom key starts where a read only key stands: the safe choice is the one made by doing nothing.
export const CUSTOM_KEY_START = everyGroupOn('read')

export function grantsNothing(type: KeyAccessType, levels: ToolAccess): boolean {
    return type === 'custom' && opensNothing(levels)
}

export function accessOf(type: KeyAccessType, levels: ToolAccess): ApiKeyAccess {
    return type === 'custom' ? { type, levels } : { type }
}

// What a key may do: read only, full, or tool by tool. Shared by the new key form and the screen
// where a client signing in by OAuth gets its key.
export function KeyAccessPicker({ type, onTypeChange, levels, onLevelsChange }: { type: KeyAccessType; onTypeChange: (type: KeyAccessType) => void; levels: ToolAccess; onLevelsChange: (levels: ToolAccess) => void }) {
    const t = useTranslations('dialogs.apiKeys')
    return (
        <div className="space-y-4">
            <div className="space-y-2">
                <span className="block px-1 text-sm font-medium">{t('newKey.type')}</span>
                <ChoiceCards label={t('newKey.type')} value={type} onChange={onTypeChange} options={KEY_TYPES.map(option => ({ value: option, label: t(`types.${option}.label`), summary: t(`types.${option}.summary`) }))} />
            </div>

            {type === 'custom' && <KeyToolGroups levels={levels} onLevelsChange={onLevelsChange} />}
        </div>
    )
}
