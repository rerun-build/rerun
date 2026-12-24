'use client'

import { MobileAppSettingsCard } from '@/components/mobile-app/MobileAppNudge'
import { groupEntries, type SettingsEntry, type SettingsGroup } from '@/components/settings/settings-entry'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ArrowLeftIcon, ChevronRight, LogOutIcon } from '@/lib/icons'
import type { SettingsScope } from '@/lib/settings/panels'
import { cn } from '@/lib/utils'
import { CardAvatar } from '@rerun/ui/chat'
import { WorkspaceLogoImage } from '@rerun/ui/chrome'
import { GLIDE } from '@rerun/ui/motion'
import { Glide, Kbd, PanelList, PanelRow, PanelSection, useScrollFade } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

type SettingsIdentity = { name: string; detail?: string; imageUrl?: string | null; fallbackImageUrl?: string }

export type SettingsNavProps = {
    scope: SettingsScope
    entries: SettingsEntry[]
    active: string | null
    // null: back to the list of the side, on a phone.
    onSelect: (entry: SettingsEntry | null) => void
    identity: SettingsIdentity
    onClose: () => void
    onSignOut: () => void
}

const ROW = 'transition-colors duration-(--motion-fast) ease-standard'

export function useSettingsText() {
    const t = useTranslations('layout.settings')
    return {
        t,
        scopeTitle: (scope: SettingsScope) => (scope === 'workspace' ? t('title') : t('scopes.account')),
        groupTitle: (group: SettingsGroup) => (group === 'account' ? null : t(`groups.${group}`)),
    }
}

// The way out, where the workspace switcher sits in the app: the one raised button of the frame.
function BackToApp({ onClose }: { onClose: () => void }) {
    const { t } = useSettingsText()
    return (
        <button type="button" onClick={onClose} className={cn('group flex h-9 w-full min-w-0 items-center gap-2 rounded-lg bg-shell-selected ps-2 pe-1.5 text-sm font-medium text-foreground shadow-shell-selected hover:bg-shell-hover', ROW)}>
            <ArrowLeftIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--motion-fast) ease-standard group-hover:-translate-x-0.5 rtl:rotate-180 rtl:group-hover:translate-x-0.5" />
            <span className="min-w-0 flex-1 truncate text-start">{t('back')}</span>
            <Kbd className="max-lg:hidden">{t('escKey')}</Kbd>
        </button>
    )
}

// Who these settings are about: the workspace's logo and name, or the person and their email.
function ScopeIdentity({ scope, identity }: { scope: SettingsScope; identity: SettingsIdentity }) {
    const { scopeTitle } = useSettingsText()
    return (
        <div className="flex min-w-0 items-center gap-2.5">
            {scope === 'workspace' ? (
                <WorkspaceLogoImage src={identity.imageUrl || identity.fallbackImageUrl || ''} fallbackSrc={identity.fallbackImageUrl} className="size-8 shrink-0 rounded-lg object-cover" />
            ) : (
                <CardAvatar src={identity.imageUrl ?? undefined} name={identity.name} className="size-8 shrink-0 rounded-full text-xs" />
            )}
            <span className="flex min-w-0 flex-col">
                <span className="truncate text-base font-semibold tracking-tight text-foreground">{scopeTitle(scope)}</span>
                <span dir="auto" className="truncate text-xs text-muted-foreground">
                    {scope === 'workspace' ? identity.name : identity.detail}
                </span>
            </span>
        </div>
    )
}

function SignOutRow({ onSignOut }: { onSignOut: () => void }) {
    const { t } = useSettingsText()
    return (
        <button type="button" onClick={onSignOut} className={cn('flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-sm text-muted-foreground hover:bg-shell-hover hover:text-foreground', ROW)}>
            <LogOutIcon className="size-4 shrink-0" />
            {t('signOut')}
        </button>
    )
}

function NavItem({ entry, selected, onSelect }: { entry: SettingsEntry; selected: boolean; onSelect: () => void }) {
    const EntryIcon = entry.icon
    return (
        <TooltipDisabledReason reason={entry.disabledReason} className="flex w-full">
            <button
                type="button"
                disabled={!!entry.disabledReason}
                data-glide-row={selected || entry.disabledReason ? undefined : ''}
                aria-current={selected ? 'page' : undefined}
                onClick={onSelect}
                className={cn('relative flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-start text-sm disabled:opacity-50', ROW, selected ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
                {selected && <motion.span layoutId="settings-nav-selection" aria-hidden transition={GLIDE} className="absolute inset-0 rounded-lg bg-shell-selected shadow-shell-selected" />}
                <EntryIcon className="relative size-4 shrink-0" />
                <span className="relative truncate">{entry.label}</span>
            </button>
        </TooltipDisabledReason>
    )
}

/**
 * The settings' column, in the place of the app's sidebar: the way back, who they are about, then one
 * flat list under group titles. The title of the group holding the open page darkens with it.
 */
export function SettingsNav({ scope, entries, active, onSelect, identity, onClose, onSignOut }: SettingsNavProps) {
    const { scopeTitle, groupTitle } = useSettingsText()
    const [listElement, setListElement] = useState<HTMLElement | null>(null)
    const fade = useScrollFade(listElement)

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center ps-2 pe-3">
                <BackToApp onClose={onClose} />
            </div>
            <div className="px-4 pt-4 pb-3">
                <ScopeIdentity scope={scope} identity={identity} />
            </div>
            <nav ref={setListElement} aria-label={scopeTitle(scope)} className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-3" style={{ maskImage: fade, WebkitMaskImage: fade }}>
                <div className="relative flex flex-col gap-4">
                    <Glide className="bg-shell-hover" />
                    {groupEntries(entries, scope).map(section => {
                        const title = groupTitle(section.group)
                        const holdsActive = section.entries.some(entry => entry.id === active)
                        return (
                            <section key={section.group} className="flex flex-col gap-0.5">
                                {title && <h3 className={cn('px-2 pb-1 text-xs font-medium', ROW, holdsActive ? 'text-foreground' : 'text-muted-foreground')}>{title}</h3>}
                                {section.entries.map(entry => (
                                    <NavItem key={entry.id} entry={entry} selected={entry.id === active} onSelect={() => onSelect(entry)} />
                                ))}
                            </section>
                        )
                    })}
                </div>
            </nav>
            <MobileAppSettingsCard />
            {scope === 'account' && (
                <div className="px-3 pb-3">
                    <SignOutRow onSignOut={onSignOut} />
                </div>
            )}
        </div>
    )
}

/** A phone has room for one thing: the list of the side's pages, then the page it opens. */
export function SettingsPhoneList({ scope, entries, onSelect, identity, onClose, onSignOut }: Omit<SettingsNavProps, 'active'>) {
    const { groupTitle } = useSettingsText()
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex h-12 shrink-0 items-center px-2">
                <div className="w-full max-w-64">
                    <BackToApp onClose={onClose} />
                </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                <div className="flex flex-col gap-6 p-4">
                    <ScopeIdentity scope={scope} identity={identity} />
                    {groupEntries(entries, scope).map(section => {
                        const title = groupTitle(section.group)
                        const list = (
                            <PanelList key={section.group}>
                                {section.entries.map(entry => (
                                    // A phone has no hover: why an entry is closed is read under its name.
                                    <PanelRow key={entry.id} icon={entry.icon} title={entry.label} description={entry.disabledReason ?? entry.description} disabled={!!entry.disabledReason} onClick={() => onSelect(entry)} actions={<ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />} />
                                ))}
                            </PanelList>
                        )
                        return title ? (
                            <PanelSection key={section.group} label={title} className="min-w-0">
                                {list}
                            </PanelSection>
                        ) : (
                            list
                        )
                    })}
                    {scope === 'account' && <SignOutRow onSignOut={onSignOut} />}
                </div>
            </div>
        </div>
    )
}
