'use client'

import { useTranslations } from 'next-intl'

import { useWorkspaceView } from '@/components/workspace-view/WorkspaceViewProvider'
import { Segmented } from '@/components/ui/segmented'
import { BoxIcon, PanelLeftIcon } from '@/lib/icons'
import { useWorkspaceViewStore } from '@/stores/workspace-view.store'

// A choice of this browser, not of the workspace: the menu stays open on the view it switched to.
export function ViewMenuRow() {
    const t = useTranslations('workspaceView.switch')
    const { view, canSwitch } = useWorkspaceView()
    if (!canSwitch) return null
    const options = [
        {
            value: 'board' as const,
            label: t('board'),
            content: (
                <>
                    <BoxIcon className="size-3.5" />
                    {t('board')}
                </>
            ),
        },
        {
            value: 'simple' as const,
            label: t('simple'),
            content: (
                <>
                    <PanelLeftIcon className="size-3.5" />
                    {t('simple')}
                </>
            ),
        },
    ]
    return (
        <div className="flex items-center gap-2 ps-2 pe-0.5 pt-0.5 pb-1">
            <span className="min-w-0 truncate text-sm text-foreground">{t('label')}</span>
            <Segmented variant="compact" label={t('label')} options={options} value={view} onChange={next => useWorkspaceViewStore.getState().choose(next)} className="ms-auto [&_[role=radio]]:px-2" />
        </div>
    )
}
