'use client'

import { useTranslations } from 'next-intl'

import { Segmented } from '@/components/ui/segmented'
import { BoxIcon, PanelLeftIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import type { WorkspaceView } from '@/lib/workspace-view'

const VIEWS = [
    { value: 'board', icon: BoxIcon },
    { value: 'simple', icon: PanelLeftIcon },
] as const satisfies readonly { value: WorkspaceView; icon: typeof BoxIcon }[]

const ignoreChange = () => {}

/** The board or the classic view, as two icons side by side. Without `onChange` it is only a picture of itself: out of reach of the keyboard and of assistive tech. */
export function ViewModeSwitch({ value, onChange, className }: { value: WorkspaceView; onChange?: (view: WorkspaceView) => void; className?: string }) {
    const t = useTranslations('workspaceView.switch')
    const options = VIEWS.map(view => ({ value: view.value, label: t(view.value), icon: view.icon }))
    if (onChange) return <Segmented variant="compact" label={t('label')} options={options} value={value} onChange={onChange} className={className} />
    return (
        <div inert className={cn('pointer-events-none inline-flex shrink-0', className)}>
            <Segmented variant="compact" label={t('label')} options={options} value={value} onChange={ignoreChange} />
        </div>
    )
}
