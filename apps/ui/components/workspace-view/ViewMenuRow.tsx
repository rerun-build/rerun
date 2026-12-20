'use client'

import { useTranslations } from 'next-intl'

import { useWorkspaceView } from '@/components/workspace-view/WorkspaceViewProvider'
import { Segmented } from '@/components/ui/segmented'
import { BoxIcon, PanelLeftIcon } from '@/lib/icons'
import { useWorkspaceViewStore } from '@/stores/workspace-view.store'

// The track is the menu's chip material and the chosen view a raised piece of it, like Settings and Members.
const MENU_MATERIAL = 'ms-auto w-44 border-0 bg-popover-chip [&_[aria-checked=true]>span:first-child]:bg-popover-raised [&_[aria-checked=true]>span:first-child]:shadow-(--shadow-popover-raised)'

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
        <div className="flex items-center gap-3 ps-2 pe-0.5 pt-0.5 pb-1">
            <span className="text-sm text-foreground">{t('label')}</span>
            <Segmented variant="field" label={t('label')} options={options} value={view} onChange={next => useWorkspaceViewStore.getState().choose(next)} className={MENU_MATERIAL} />
        </div>
    )
}
