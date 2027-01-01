'use client'

import { CalendarClockIcon, CircleUserIcon, MessageCircleQuestionIcon } from '../icons'
import { useKitTranslations } from '../locale'
import { SidePanelTabSwitcher } from '../primitives'

export type ForemanTab = 'assistant' | 'routines'

// `card`: the second tab holds the Chief of Staff's card, its routines one of the screens on it.
export function ForemanTabsBar({ tab, onTabChange, card = false }: { tab: ForemanTab; onTabChange: (tab: ForemanTab) => void; card?: boolean }) {
    const t = useKitTranslations()
    return (
        <SidePanelTabSwitcher
            label={t('foreman.tabsLabel')}
            value={tab}
            onChange={onTabChange}
            tabs={[
                { id: 'assistant', icon: MessageCircleQuestionIcon, label: t('foreman.tabs.assistant') },
                card ? { id: 'routines', icon: CircleUserIcon, label: t('foreman.tabs.card') } : { id: 'routines', icon: CalendarClockIcon, label: t('foreman.tabs.routines') },
            ]}
        />
    )
}
