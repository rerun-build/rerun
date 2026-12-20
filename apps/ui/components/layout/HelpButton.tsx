'use client'

import { useSupport } from '@/components/brand/useSupport'
import { ChromePill } from '@rerun/ui/chrome'
import { HelpMenuItems } from '@/components/layout/ToolbarActions'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { HeadsetIcon, HelpCircleIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { useRef } from 'react'

// `label`: the icon and its name, opening upward, for the foot of the Simple view's list.
export function HelpButton({ trigger = 'chrome' }: { trigger?: 'chrome' | 'label' }) {
    const t = useTranslations('layout.help')
    const support = useSupport()
    // The menu hands focus back to its trigger as it closes, which the checklist popover would read
    // as a click outside and close on the spot.
    const openingGettingStarted = useRef(false)

    return (
        <DropdownMenu modal={false}>
            {trigger === 'label' ? (
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="shrink-0 px-2 text-muted-foreground hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground">
                        <HelpCircleIcon className="size-4" />
                        {t('label')}
                    </Button>
                </DropdownMenuTrigger>
            ) : (
                <TooltipLabeled label={t('label')} side="bottom">
                    <DropdownMenuTrigger asChild>
                        <ChromePill start="icon" end="icon" aria-label={t('label')}>
                            <HelpCircleIcon className="size-4 text-muted-foreground" />
                        </ChromePill>
                    </DropdownMenuTrigger>
                </TooltipLabeled>
            )}
            <DropdownMenuContent
                align={trigger === 'label' ? 'end' : 'start'}
                side={trigger === 'label' ? 'top' : 'bottom'}
                className="w-56 max-h-[calc(100dvh-5rem)] overflow-y-auto"
                onCloseAutoFocus={event => {
                    if (!openingGettingStarted.current) return
                    openingGettingStarted.current = false
                    event.preventDefault()
                }}
            >
                {support.available && (
                    <>
                        <DropdownMenuItem onSelect={() => support.open()} className="gap-2 text-muted-foreground">
                            <HeadsetIcon className="size-4" />
                            {t('contactSupport')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                    </>
                )}
                <HelpMenuItems
                    onOpenGettingStarted={() => {
                        openingGettingStarted.current = true
                    }}
                />
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
