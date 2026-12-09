'use client'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { CheckIcon, ChevronRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { REASONING_EFFORT_KEY as EFFORT_KEY, type ReasoningEffort } from '@rerun/contracts'
import { useIsMobile } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react'

const EFFORT_HINT_KEY = {
    default: 'effortDefaultHint',
    low: 'effortLowHint',
    medium: 'effortMediumHint',
    high: 'effortHighHint',
    xhigh: 'effortXhighHint',
    max: 'effortMaxHint',
    ultra: 'effortUltraHint',
} as const

const OPEN_DELAY_MS = 120
const CLOSE_DELAY_MS = 200

// The submenu lives in a portal, but React still bubbles its events up to the model row beneath it:
// a click would pick the row without its level, and cmdk would read the arrows and Enter.
const keepInSubmenu = (e: SyntheticEvent) => e.stopPropagation()

type HoverSubmenu = ReturnType<typeof useHoverSubmenu>

// One submenu open at a time across the list, the way a menu's submenus behave: the row under the
// mouse opens its own after a beat, and the pointer has a moment to cross over to it.
export function useHoverSubmenu() {
    const [openKey, setOpenKey] = useState<string | null>(null)
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
    useEffect(() => () => clearTimeout(timer.current), [])
    const later = useCallback((next: string | null, delay: number) => {
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setOpenKey(next), delay)
    }, [])
    return useMemo(
        () => ({
            openKey,
            enter: (key: string) => later(key, OPEN_DELAY_MS),
            leave: () => later(null, CLOSE_DELAY_MS),
            keep: () => clearTimeout(timer.current),
            show: (key: string) => {
                clearTimeout(timer.current)
                setOpenKey(key)
            },
            close: () => {
                clearTimeout(timer.current)
                setOpenKey(null)
            },
        }),
        [openKey, later]
    )
}

type ModelRowMenuProps = {
    menuKey: string
    hover: HoverSubmenu
    modelName: string
    levels: readonly ReasoningEffort[]
    effort: ReasoningEffort | null
    onPickEffort: (effort: ReasoningEffort | null) => void
}

// The arrow at the very end of a model row, shown on the row under the pointer, and the submenu it
// opens beside the picker (under the row on a phone, where the side has no room): the reasoning levels
// the model takes, Default first. Picking a level picks the row. The mouse opens it by resting on the
// arrow, a tap by the arrow.
export function ModelRowMenu({ menuKey, hover, modelName, levels, effort, onPickEffort }: ModelRowMenuProps) {
    const t = useTranslations('agent.modelSelector')
    const isMobile = useIsMobile()
    const open = hover.openKey === menuKey
    return (
        <Popover open={open} onOpenChange={next => (next ? hover.show(menuKey) : hover.close())}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label={t('reasoningOf', { model: modelName })}
                    className="inline-flex shrink-0 items-center rounded px-0.5 py-0.5 text-muted-foreground opacity-0 transition-opacity group-hover/model:opacity-60 group-data-[selected=true]/model:opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-50"
                    onClick={keepInSubmenu}
                    onPointerEnter={event => event.pointerType === 'mouse' && hover.enter(menuKey)}
                    onPointerLeave={event => event.pointerType === 'mouse' && hover.leave()}
                >
                    <ChevronRightIcon className="size-3.5" />
                </button>
            </PopoverTrigger>
            <PopoverContent
                side={isMobile ? 'bottom' : 'right'}
                align={isMobile ? 'end' : 'start'}
                sideOffset={isMobile ? 4 : 12}
                collisionPadding={8}
                className="w-64 max-w-[calc(100vw-2rem)] gap-0 p-1"
                onOpenAutoFocus={event => event.preventDefault()}
                onCloseAutoFocus={event => event.preventDefault()}
                onClick={keepInSubmenu}
                onPointerMove={keepInSubmenu}
                onKeyDown={keepInSubmenu}
                onPointerEnter={hover.keep}
                onPointerLeave={event => event.pointerType === 'mouse' && hover.leave()}
            >
                <div role="group" aria-label={t('reasoning')}>
                    <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{t('reasoning')}</p>
                    {[null, ...levels].map(level => (
                        <button
                            key={level ?? 'default'}
                            type="button"
                            onClick={() => {
                                hover.close()
                                onPickEffort(level)
                            }}
                            className="flex w-full items-center gap-3 rounded-sm px-2 py-1.5 text-start text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                        >
                            <span className="flex-1 whitespace-nowrap">{t(EFFORT_KEY[level ?? 'default'])}</span>
                            <span className="text-xs text-muted-foreground">{t(EFFORT_HINT_KEY[level ?? 'default'])}</span>
                            <CheckIcon className={cn('size-3.5 shrink-0', level === effort ? 'opacity-100' : 'opacity-0')} />
                        </button>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    )
}
