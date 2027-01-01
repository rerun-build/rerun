'use client'

import { track } from '@rerun/analytics/client'
import { CardAvatar } from '@rerun/ui/chat'
import { CountPip, PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState, type MouseEvent, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { ChevronRightIcon, HelpCircleIcon, Menu } from '@/lib/icons'

import type { ConsoleNav } from './ConsoleRail'
import { RAIL_GROUPS } from './rail-groups'
import { AccountMenuContent, HelpMenuContent, OrganizationMenu } from './RailMenus'

type PhoneBarProps = ConsoleNav & { top?: ReactNode; corner?: ReactNode; badge?: ReactNode }

// On a phone, one bar: the organization on the left, and on the right the menu that holds the whole rail.
export function PhoneBar(props: PhoneBarProps) {
    const t = useTranslations('organization.nav')
    const [open, setOpen] = useState(false)
    const onOpenChange = (next: boolean) => {
        setOpen(next)
        if (next) track('console_phone_menu_opened', {})
    }
    return (
        <div className="flex h-12 shrink-0 items-center gap-1 px-2 md:hidden">
            <OrganizationMenu organization={props.organization} viewer={props.viewer} />
            <span className="flex-1" />
            <Sheet open={open} onOpenChange={onOpenChange}>
                <SheetTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label={t('openMenu')} className="size-10 shrink-0">
                        <Menu className="size-5" />
                    </Button>
                </SheetTrigger>
                <SheetContent
                    side="right"
                    aria-describedby={undefined}
                    tabIndex={-1}
                    // Focus on the sheet itself: on its first row, a tap would light it up.
                    onOpenAutoFocus={event => {
                        event.preventDefault()
                        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
                    }}
                    className="gap-0 bg-background p-0 data-[side=right]:w-[calc(100%-3rem)] data-[side=right]:sm:max-w-sm"
                >
                    <SheetTitle className="flex h-12 shrink-0 items-center px-4 text-sm font-medium">{t('menu')}</SheetTitle>
                    <PhoneMenu {...props} onLeave={() => setOpen(false)} />
                </SheetContent>
            </Sheet>
        </div>
    )
}

const CHEVRON = <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
const HERE = <span aria-hidden className="me-1.5 size-1.5 shrink-0 rounded-full bg-foreground" />

function PhoneMenu({ active, hrefs, clients, outOfCredits, viewer, top, corner, badge, onLeave }: PhoneBarProps & { onLeave: () => void }) {
    const t = useTranslations('organization')
    const leaveOnLink = (event: MouseEvent) => {
        if ((event.target as Element).closest('a')) onLeave()
    }
    return (
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pt-1 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {top && <div onClick={leaveOnLink}>{top}</div>}
            {RAIL_GROUPS.map(group => (
                <PanelSection key={group.id} label={t(`nav.groups.${group.id}`)} aside={group.id === 'clients' && clients !== null ? <span className="text-xs text-muted-foreground tabular-nums">{clients}</span> : undefined}>
                    <PanelList>
                        {group.entries.map(({ id, icon }) => {
                            const href = hrefs[id]
                            const opened = () => {
                                track('console_phone_section_opened', { section: id })
                                onLeave()
                            }
                            return href && <PanelRow key={id} icon={icon} title={t(`nav.${id}`)} link={<Link href={href} aria-current={id === active ? 'page' : undefined} onClick={opened} />} meta={id === 'credit' && outOfCredits > 0 && <CountPip count={outOfCredits} tone="error" />} actions={id === active ? HERE : CHEVRON} />
                        })}
                    </PanelList>
                </PanelSection>
            ))}
            {corner && (
                <div className="-mb-2" onClick={leaveOnLink}>
                    {corner}
                </div>
            )}
            <PanelList>
                {viewer && (
                    <div className="flex items-center">
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <div className="min-w-0 flex-1">
                                    <PanelRow leading={<CardAvatar src={viewer.photo} name={viewer.name ?? viewer.email ?? ''} className="ms-3 size-8 text-xs" />} title={viewer.name ?? viewer.email} description={viewer.name ? viewer.email : undefined} onClick={() => {}} actions={CHEVRON} />
                                </div>
                            </DropdownMenuTrigger>
                            <AccountMenuContent viewer={viewer} side="bottom" />
                        </DropdownMenu>
                        {badge && (
                            <span className="shrink-0 pe-4" onClick={leaveOnLink}>
                                {badge}
                            </span>
                        )}
                    </div>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <div>
                            <PanelRow icon={HelpCircleIcon} title={t('menus.help')} onClick={() => {}} actions={CHEVRON} />
                        </div>
                    </DropdownMenuTrigger>
                    <HelpMenuContent email={viewer?.email ?? null} side="bottom" />
                </DropdownMenu>
            </PanelList>
        </div>
    )
}
