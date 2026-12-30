'use client'

import { AnimatedSize } from '@rerun/ui/steps'
import type { ComponentType, ReactNode } from 'react'

import { AccountAvatar } from '@/components/apps/PaidAppViews'
import { PanelList } from '@/components/ui/panel-list'
import { PANEL_CARD, PanelToggle } from '@/components/ui/panel-row'
import { cn } from '@/lib/utils'

type AccountWake<Event extends string> = {
    title: string
    // The group's name for a screen reader: `title` alone does not say which account it is about.
    label: string
    lockedReason?: string
    events: { key: Event; icon: ComponentType<{ className?: string }>; title: string; description?: string; on: boolean }[]
}

type AppAccountCardProps<Event extends string> = {
    name: string
    description?: ReactNode
    checked: boolean
    disabled?: boolean
    lockedReason?: string
    wake: AccountWake<Event>
    onToggle: (on: boolean) => void
    onEvent: (event: Event, on: boolean) => void
    // Under the name while the account is on: a button to sign it in again.
    children?: ReactNode
}

const Leading = ({ children }: { children: ReactNode }) => <span className="flex h-10 w-8 items-center justify-center">{children}</span>

// An account and what it wakes the coworker for are one block: the events belong to the name above them.
export function AppAccountCard<Event extends string>({ name, description, checked, disabled, lockedReason, wake, onToggle, onEvent, children }: AppAccountCardProps<Event>) {
    return (
        <div className={cn('overflow-hidden', PANEL_CARD)}>
            <PanelList className="rounded-none bg-transparent">
                <PanelToggle
                    leading={
                        <Leading>
                            <AccountAvatar name={name} />
                        </Leading>
                    }
                    title={<span className="line-clamp-2 break-words">{name}</span>}
                    description={description}
                    checked={checked}
                    disabled={disabled}
                    disabledReason={lockedReason}
                    onCheckedChange={onToggle}
                >
                    {children}
                </PanelToggle>
            </PanelList>
            <AnimatedSize>
                {checked && wake.events.length > 0 && (
                    <div role="group" aria-label={wake.label} className="border-t border-border/60">
                        <p className="px-4 pt-3 text-xs text-muted-foreground">{wake.title}</p>
                        <PanelList className="rounded-none bg-transparent">
                            {wake.events.map(({ key, icon: Glyph, title, description: detail, on }) => (
                                <PanelToggle
                                    key={key}
                                    leading={
                                        <Leading>
                                            <Glyph className={cn('size-4 text-muted-foreground transition-opacity ease-standard duration-(--motion-fast)', !on && 'opacity-50')} />
                                        </Leading>
                                    }
                                    title={<span className="font-normal">{title}</span>}
                                    description={detail}
                                    checked={on}
                                    disabled={disabled}
                                    disabledReason={wake.lockedReason}
                                    onCheckedChange={next => onEvent(key, next)}
                                />
                            ))}
                        </PanelList>
                    </div>
                )}
            </AnimatedSize>
        </div>
    )
}
