'use client'

import { ChoiceCards } from '@/components/ui/choice-cards'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { everyGroupOn, opensNothing, TOOL_GROUPS, TOOL_LEVELS, type ApiKeyAccess, type ToolAccess } from '@/lib/mcp/key-access'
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

// What a key may do: read only, full, or group by group. Shared by the new key form and the screen
// where a client signing in by OAuth gets its key.
export function KeyAccessPicker({ type, onTypeChange, levels, onLevelsChange }: { type: KeyAccessType; onTypeChange: (type: KeyAccessType) => void; levels: ToolAccess; onLevelsChange: (levels: ToolAccess) => void }) {
    const t = useTranslations('dialogs.apiKeys')
    const tLevel = useTranslations('dialogs.apiKeys.levels')
    return (
        <div className="space-y-4">
            <div className="space-y-2">
                <span className="block px-1 text-sm font-medium">{t('newKey.type')}</span>
                <ChoiceCards label={t('newKey.type')} value={type} onChange={onTypeChange} options={KEY_TYPES.map(option => ({ value: option, label: t(`types.${option}.label`), summary: t(`types.${option}.summary`) }))} />
            </div>

            {type === 'custom' && (
                <PanelList>
                    {TOOL_GROUPS.map(group => {
                        const grant = levels[group]
                        return <PanelRow key={group} title={t(`groups.${group}`)} actions={<Segmented variant="compact" label={t(`groups.${group}`)} value={typeof grant === 'string' ? grant : null} onChange={level => onLevelsChange({ ...levels, [group]: level })} options={TOOL_LEVELS.map(level => ({ value: level, label: tLevel(level) }))} />} />
                    })}
                </PanelList>
            )}
        </div>
    )
}
