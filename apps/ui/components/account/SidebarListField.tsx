'use client'

import { useTranslations } from 'next-intl'

import { PanelRow } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { useWorkspaceView } from '@/components/workspace-view/WorkspaceViewProvider'
import { PanelLeftIcon } from '@/lib/icons'
import { setSidebarList, SIDEBAR_LISTS, useSidebarList } from '@/lib/sidebar-list'

const LABEL = { coworkers: 'sidebarCoworkers', conversations: 'sidebarConversations' } as const

/** Whether the Classic view lists the coworkers or their conversations. The Board has no such list. */
export function SidebarListField() {
    const t = useTranslations('account.display')
    const list = useSidebarList()
    const { view } = useWorkspaceView()
    if (view !== 'simple') return null
    return (
        <PanelRow
            icon={PanelLeftIcon}
            title={t('sidebar')}
            actions={<Segmented variant="compact" label={t('sidebar')} value={list} onChange={setSidebarList} options={SIDEBAR_LISTS.map(value => ({ value, label: t(LABEL[value]) }))} />}
        />
    )
}
