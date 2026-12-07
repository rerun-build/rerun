'use client'

import { ChromeBar, ChromeButton, ChromeDivider } from './chrome/ChromeSurface'
import { TooltipLabeled } from './primitives/tooltip'
import { cn } from './cn'
import { FocusCenterIcon, MinusIcon, PlusIcon } from './icons'
import { useKitTranslations } from './locale'

export type CanvasViewControlsPlacement = 'bottom-right' | 'top-right'

type CanvasViewControlsProps = {
    onZoomIn: () => void
    onZoomOut: () => void
    onRecenter: () => void
    placement?: CanvasViewControlsPlacement
    className?: string
}

// Sits on the consent banner's inset (0px without a banner), like the sheets: on mobile it is `fixed
// bottom-0` and would cover half of the pill. At the top, nothing to avoid.
const PLACEMENT: Record<CanvasViewControlsPlacement, string> = {
    'bottom-right': 'bottom-[calc(1rem+var(--chrome-bottom-inset))] end-4',
    'top-right': 'top-(--chrome-top) end-4',
}

// Vertical pill (zoom in / zoom out / recenter) shared by the iso board and the dashboard. Same design
// as ModeSwitcher/WorkspaceSwitcher (non-animated beam); instant tooltips (delay 0).
export function CanvasViewControls({ onZoomIn, onZoomOut, onRecenter, placement = 'bottom-right', className }: CanvasViewControlsProps) {
    const t = useKitTranslations()
    return (
        <ChromeBar orientation="vertical" className={cn('absolute z-40', PLACEMENT[placement], className)}>
            <TooltipLabeled label={t('canvas.zoomIn')} side="left">
                <ChromeButton aria-label={t('canvas.zoomIn')} icon={PlusIcon} onPointerDown={e => e.stopPropagation()} onClick={onZoomIn} />
            </TooltipLabeled>
            <TooltipLabeled label={t('canvas.zoomOut')} side="left">
                <ChromeButton aria-label={t('canvas.zoomOut')} icon={MinusIcon} onPointerDown={e => e.stopPropagation()} onClick={onZoomOut} />
            </TooltipLabeled>
            <ChromeDivider orientation="horizontal" />
            <TooltipLabeled label={t('canvas.recenter')} side="left">
                <ChromeButton aria-label={t('canvas.recenterView')} icon={FocusCenterIcon} onPointerDown={e => e.stopPropagation()} onClick={onRecenter} />
            </TooltipLabeled>
        </ChromeBar>
    )
}
