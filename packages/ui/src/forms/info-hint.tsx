'use client'

import type { ReactNode } from 'react'

import { InfoIcon } from '../icons'
import { useKitTranslations } from '../locale'
import { Popover, PopoverContent, PopoverTrigger } from './popover'

// The small « i » beside a title: one or two sentences on what the setting changes. A click opens it, so it works
// on a phone too.
export function InfoHint({ about, onOpen, children }: { about: string; onOpen?: () => void; children: ReactNode }) {
    const t = useKitTranslations()
    return (
        <Popover onOpenChange={open => open && onOpen?.()}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={t('infoHint', { about })}
                    className="-my-1 inline-flex size-6 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground transition-colors duration-(--motion-fast) ease-standard outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:text-foreground"
                >
                    <InfoIcon className="size-3.5" />
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" collisionPadding={16} className="w-72 max-w-[calc(100vw-2rem)] p-3 text-sm font-normal text-pretty">
                {children}
            </PopoverContent>
        </Popover>
    )
}
