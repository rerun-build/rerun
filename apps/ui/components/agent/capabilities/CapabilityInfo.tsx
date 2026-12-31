'use client'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { InfoIcon } from '@/lib/icons'
import { useIsMobile } from '@rerun/ui/primitives/use-is-mobile'
import { useTranslations } from 'next-intl'
import { useState, type MouseEvent } from 'react'

import type { Capability } from './types'

export function CapabilityInfo({ capability }: { capability: Capability }) {
    const t = useTranslations('agent.agentPanelTools')
    const isMobile = useIsMobile()
    const [open, setOpen] = useState(false)

    // A tooltip only opens on hover, and closes on a click: a finger has nothing else than the tap. The
    // icon sits in the label of the switch, which the tap must not move.
    const openOnTap = (event: MouseEvent) => {
        event.preventDefault()
        setOpen(true)
    }

    return (
        <Tooltip open={open} onOpenChange={setOpen}>
            <TooltipTrigger asChild>
                <button type="button" onClick={openOnTap} aria-label={t('about', { capability: capability.label })} className="relative shrink-0 text-muted-foreground/60 transition-colors after:absolute after:-inset-1.5 hover:text-foreground">
                    <InfoIcon className="size-3.5" />
                </button>
            </TooltipTrigger>
            <TooltipContent side={isMobile ? 'top' : 'right'} collisionPadding={12} className="max-w-65">
                <div className="max-h-[calc(var(--radix-tooltip-content-available-height)-1rem)] overflow-y-auto">
                    <p className="text-xs">{capability.help}</p>
                    {capability.tools.length > 0 && (
                        <div className="mt-1.5 w-full border-t border-background/20 pt-1.5">
                            <p className="mb-1 text-[10px] tracking-wide text-background/60 uppercase">{t('includes')}</p>
                            <ul className="space-y-0.5">
                                {capability.tools.map(tool => (
                                    <li key={tool.name} className="line-clamp-2 text-[11px] text-background/80">
                                        {tool.description || tool.name}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            </TooltipContent>
        </Tooltip>
    )
}
