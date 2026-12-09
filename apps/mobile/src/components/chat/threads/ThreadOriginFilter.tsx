import type { ThreadOrigin } from '@rerun/contracts'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import { MenuSection, MenuToggle, NativeMenu } from '@/components/ui/NativeMenu'
import type { SystemSymbolIcon } from '@/components/ui/system-symbols'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import type { OriginChoice, OriginEntry } from './general-threads'

const ORIGIN_ICON: Record<ThreadOrigin, IconName & SystemSymbolIcon> = { chat: 'messages-square', routine: 'calendar-clock', webhook: 'webhook', coworker: 'users' }

type ThreadOriginFilterProps = {
    origins: OriginEntry[]
    value: OriginChoice
    onChange: (value: OriginChoice) => void
}

// Narrows the Threads sheet to what one kind of event started: a thread opened by hand, a routine, a webhook, another coworker.
export function ThreadOriginFilter({ origins, value, onChange }: ThreadOriginFilterProps) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.threadsSheet.origins')
    const icon = value === 'all' ? null : ORIGIN_ICON[value]
    // Counted only once the list holds every thread: a count of what was read would be wrong.
    const counted = origins.every(entry => entry.count !== null)
    const total = origins.reduce((sum, entry) => sum + (entry.count ?? 0), 0)
    const allLabel = counted ? t('withCount', { origin: t('all'), count: total }) : t('all')
    const current = value === 'all' ? t('all') : t(value)
    return (
        <View style={{ alignItems: 'center' }}>
            <NativeMenu
                glass="capsule"
                label={t('filterLabel', { current })}
                trigger={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: spacing.md }}>
                        {icon && <Icon name={icon} size={14} color={theme.foreground} />}
                        <AppText variant="footnote" medium numberOfLines={1} maxFontSizeMultiplier={1.3}>
                            {value === 'all' ? allLabel : current}
                        </AppText>
                        <Icon name="chevron-down" size={12} color={theme.mutedForeground} />
                    </View>
                }
            >
                <MenuToggle label={allLabel} isOn={value === 'all'} onChange={() => onChange('all')} />
                <MenuSection>
                    {origins.map(entry => (
                        <MenuToggle key={entry.origin} label={entry.count === null ? t(entry.origin) : t('withCount', { origin: t(entry.origin), count: entry.count })} icon={ORIGIN_ICON[entry.origin]} isOn={value === entry.origin} onChange={() => onChange(entry.origin)} />
                    ))}
                </MenuSection>
            </NativeMenu>
        </View>
    )
}
