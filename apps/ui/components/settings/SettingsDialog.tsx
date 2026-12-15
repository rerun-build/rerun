'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { MobileAppSettingsCard } from '@/components/mobile-app/MobileAppNudge'
import type { SettingsSubPage } from '@/components/settings/settings-sub-page'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { PanelSteps } from '@/components/ui/panel-steps'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { ChevronRight, LogOutIcon, Settings2Icon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { WorkspaceLogoImage } from '@rerun/ui/chrome'
import { CardAvatar } from '@rerun/ui/chat'
import { PANEL_CARD, ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ComponentType, ReactNode, Ref } from 'react'

type SettingsScope = 'workspace' | 'account'

export type SettingsEntry = {
    id: string
    scope: SettingsScope
    icon: ComponentType<{ className?: string }>
    // In the list. A sub-entry has a short one there, and its `title` heads its page.
    label: string
    title?: string
    description: string
    disabledReason?: string
    // An entry without a page of its own (billing): choosing it closes the dialog and does this.
    action?: () => void
    // A group (the notifications, the API): no page of its own, choosing it opens its first sub-entry.
    children?: SettingsEntry[]
}

type SettingsIdentity = { name: string; detail?: string; imageUrl?: string | null; fallbackImageUrl?: string }

type SettingsDialogBodyProps = {
    // A phone gets one page at a time: the list of both scopes, then the page it opens.
    compact: boolean
    entries: SettingsEntry[]
    active: string | null
    onSelect: (id: string | null) => void
    workspace: SettingsIdentity
    account: SettingsIdentity
    onSignOut: () => void
    // What the page reports to the header: a step inside it, or more for its first screen.
    subPage?: SettingsSubPage | null
    // The page of the active entry.
    children: ReactNode
}

const SCOPES: SettingsScope[] = ['workspace', 'account']

export function SettingsDialog({ open, onOpenChange, ...body }: SettingsDialogBodyProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* Focus lands on the page shown, not on the first entry of the list, which may be greyed out. */}
            <DialogContent
                className={SETTINGS_FRAME}
                onOpenAutoFocus={event => {
                    const current = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[aria-current="page"]')
                    if (!current) return
                    event.preventDefault()
                    current.focus({ preventScroll: true })
                }}
            >
                <SettingsDialogBody {...body} />
            </DialogContent>
        </Dialog>
    )
}

const SETTINGS_FRAME = 'gap-0 overflow-hidden p-0 max-sm:h-[85dvh] sm:max-w-4xl'

function SettingsDialogBody(props: SettingsDialogBodyProps) {
    return props.compact ? <SettingsPhoneList {...props} /> : <SettingsSidebar {...props} />
}

function useScopeText() {
    const t = useTranslations('layout.settings')
    return { scopeLabel: (scope: SettingsScope) => t(`scopes.${scope}`), t }
}

function IdentityMark({ scope, identity, size }: { scope: SettingsScope; identity: SettingsIdentity; size: 'sm' | 'md' }) {
    const box = size === 'sm' ? 'size-5' : 'size-9'
    if (scope === 'workspace') return <WorkspaceLogoImage src={identity.imageUrl || identity.fallbackImageUrl || ''} fallbackSrc={identity.fallbackImageUrl} className={cn(box, 'shrink-0 rounded-md object-cover')} />
    return <CardAvatar src={identity.imageUrl ?? undefined} name={identity.name} className={cn(box, 'shrink-0 rounded-full text-xs')} />
}

const isOpen = (entry: SettingsEntry) => !entry.disabledReason && !entry.action

// A group the person may not open stays one greyed entry, its sub-entries out of sight.
const subEntries = (entry: SettingsEntry) => (entry.children?.length && isOpen(entry) ? entry.children : null)

// The page shown when none is asked for: the first one the person may open.
export function firstOpenEntry(entries: SettingsEntry[]) {
    const pages = entries.flatMap(entry => subEntries(entry) ?? [entry])
    return pages.find(isOpen) ?? pages[0]
}

// What an id opens: its entry, or for a group the first of its sub-entries the person may open.
export function resolveEntry(entries: SettingsEntry[], id: string | null): SettingsEntry | undefined {
    for (const entry of entries) {
        const children = subEntries(entry)
        if (entry.id === id) return children ? (children.find(isOpen) ?? children[0]) : entry
        const child = children?.find(candidate => candidate.id === id)
        if (child) return child
    }
    return undefined
}

function EntryPageHeader({ entry, subPage, onBack, backLabel, depth }: { entry: SettingsEntry; subPage?: SettingsSubPage | null; onBack?: () => void; backLabel?: string; depth: number }) {
    const step = subPage?.onBack ? subPage : null
    return (
        <DialogHeaderBar
            icon={step?.icon ?? entry.icon}
            title={step?.title ?? entry.title ?? entry.label}
            description={step ? step.description : (subPage?.description ?? entry.description)}
            actions={subPage?.actions}
            onBack={step?.onBack ?? onBack}
            backLabel={step ? (step.backLabel ?? entry.label) : backLabel}
            page={{ key: step ? `${entry.id}:${step.key}` : entry.id, depth: depth + (step ? 1 : 0) }}
        />
    )
}

// The panels of the account bring their own padding and scrolling, as they did as tabs.
function EntryPage({ children }: { children: ReactNode }) {
    return (
        <ScrollFade className="min-h-0 flex-1">
            <div className="flex flex-col max-sm:pb-[env(safe-area-inset-bottom)]">{children}</div>
        </ScrollFade>
    )
}

// Several panels on one page (the profile and the ways to sign in), each across the page under its own title.
export function SettingsPageSection({ ref, title, tone = 'default', children }: { ref?: Ref<HTMLElement>; title?: string; tone?: 'default' | 'destructive'; children: ReactNode }) {
    return (
        <section ref={ref} className="border-b last:border-b-0">
            {title && <h3 className={cn('px-4 pt-5 text-xs font-medium', tone === 'destructive' ? 'text-destructive' : 'text-muted-foreground')}>{title}</h3>}
            {children}
        </section>
    )
}

function SignOutButton({ onSignOut, className }: { onSignOut: () => void; className?: string }) {
    const { t } = useScopeText()
    return (
        <button type="button" onClick={onSignOut} className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground', className)}>
            <LogOutIcon className="size-4" />
            {t('signOut')}
        </button>
    )
}

function SidebarItem({ entry, selected, inGroup, onSelect }: { entry: SettingsEntry; selected: boolean; inGroup?: boolean; onSelect: () => void }) {
    const EntryIcon = entry.icon
    return (
        <TooltipDisabledReason reason={entry.disabledReason}>
            <button
                type="button"
                disabled={!!entry.disabledReason}
                aria-current={selected ? 'page' : undefined}
                onClick={onSelect}
                className={cn(
                    'flex h-8 w-full items-center gap-2 rounded-md px-2 text-start text-sm transition-colors disabled:opacity-50',
                    selected ? 'bg-accent font-medium text-foreground' : inGroup ? 'font-medium text-foreground hover:bg-accent/60' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                )}
            >
                <EntryIcon className="size-4 shrink-0" />
                <span className="truncate">{entry.label}</span>
            </button>
        </TooltipDisabledReason>
    )
}

// The sub-entries hang under their group on a thin line, in line with the group's icon.
function SidebarGroup({ entry, items, shownId, onSelect }: { entry: SettingsEntry; items: SettingsEntry[]; shownId: string; onSelect: (id: string) => void }) {
    const inGroup = items.some(child => child.id === shownId)
    return (
        <>
            <SidebarItem entry={entry} selected={false} inGroup={inGroup} onSelect={() => onSelect(entry.id)} />
            <div className="ms-4 flex flex-col gap-0.5 border-s ps-2">
                {items.map(child => (
                    <TooltipDisabledReason key={child.id} reason={child.disabledReason}>
                        <button
                            type="button"
                            disabled={!!child.disabledReason}
                            aria-current={child.id === shownId ? 'page' : undefined}
                            onClick={() => onSelect(child.id)}
                            className={cn('flex h-7 w-full items-center rounded-md px-2 text-start text-sm transition-colors disabled:opacity-50', child.id === shownId ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground')}
                        >
                            <span className="truncate">{child.label}</span>
                        </button>
                    </TooltipDisabledReason>
                ))}
            </div>
        </>
    )
}

function SettingsSidebar({ entries, active, onSelect, workspace, account, onSignOut, subPage, children }: SettingsDialogBodyProps) {
    const { scopeLabel, t } = useScopeText()
    const shown = resolveEntry(entries, active) ?? firstOpenEntry(entries)

    return (
        <div className="grid min-h-0 w-full min-w-0 flex-1 grid-cols-[14rem_minmax(0,1fr)] sm:h-[min(40rem,88dvh)]">
            <nav className="flex min-h-0 flex-col border-e bg-muted/30">
                <ScrollFade className="min-h-0 flex-1">
                    <div className="flex flex-col gap-5 p-2 pt-4">
                        {SCOPES.map(scope => (
                            <section key={scope} className="flex flex-col gap-0.5">
                                <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{scopeLabel(scope)}</p>
                                {scope === 'workspace' && (
                                    <div className="mb-1 flex min-w-0 items-center gap-2 px-2 py-1">
                                        <IdentityMark scope={scope} identity={workspace} size="sm" />
                                        <span dir="auto" className="truncate text-sm font-medium text-foreground">
                                            {workspace.name}
                                        </span>
                                    </div>
                                )}
                                {entries
                                    .filter(entry => entry.scope === scope)
                                    .map(entry => {
                                        const items = subEntries(entry)
                                        return items ? <SidebarGroup key={entry.id} entry={entry} items={items} shownId={shown.id} onSelect={onSelect} /> : <SidebarItem key={entry.id} entry={entry} selected={entry.id === shown.id} onSelect={() => onSelect(entry.id)} />
                                    })}
                            </section>
                        ))}
                    </div>
                </ScrollFade>
                <MobileAppSettingsCard />
                <div className="flex shrink-0 items-center gap-2 border-t p-2 ps-3">
                    <IdentityMark scope="account" identity={account} size="sm" />
                    <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                        {account.name}
                    </span>
                    <TooltipLabeled label={t('signOut')}>
                        <button type="button" onClick={onSignOut} aria-label={t('signOut')} className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                            <LogOutIcon className="size-4" />
                        </button>
                    </TooltipLabeled>
                </div>
            </nav>
            <div className="flex min-h-0 min-w-0 flex-col">
                <EntryPageHeader entry={shown} subPage={subPage} depth={0} />
                <PanelSteps stepKey={shown.id} depth={0}>
                    <EntryPage>{children}</EntryPage>
                </PanelSteps>
            </div>
        </div>
    )
}

function PhoneRow({ entry, onSelect }: { entry: SettingsEntry; onSelect: () => void }) {
    return (
        <TooltipDisabledReason reason={entry.disabledReason}>
            <button type="button" disabled={!!entry.disabledReason} onClick={onSelect} className="flex w-full items-center gap-3 px-3 py-2.5 text-start transition-colors hover:bg-accent/40 disabled:opacity-50">
                <Icon size="sm" icon={entry.icon} />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{entry.title ?? entry.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{entry.description}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
            </button>
        </TooltipDisabledReason>
    )
}

function SettingsPhoneList({ entries, active, onSelect, workspace, account, onSignOut, subPage, children }: SettingsDialogBodyProps) {
    const { scopeLabel, t } = useScopeText()
    const shown = resolveEntry(entries, active)
    const identities = { workspace, account }

    if (shown) {
        return (
            <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col sm:h-[min(40rem,88dvh)]">
                <EntryPageHeader entry={shown} subPage={subPage} depth={1} onBack={() => onSelect(null)} backLabel={t('title')} />
                <PanelSteps stepKey={shown.id} depth={1}>
                    <EntryPage>{children}</EntryPage>
                </PanelSteps>
            </div>
        )
    }

    return (
        <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col sm:h-[min(40rem,88dvh)]">
            <DialogHeaderBar icon={Settings2Icon} title={t('title')} description={t('description')} page={{ key: 'list', depth: 0 }} />
            <PanelSteps stepKey="list" depth={0}>
                <ScrollFade className="min-h-0 flex-1">
                    <div className="grid gap-4 p-4">
                        {SCOPES.map(scope => (
                            <section key={scope} className="flex min-w-0 flex-col gap-2">
                                <p className="px-1 text-xs font-medium text-muted-foreground">{scopeLabel(scope)}</p>
                                <div className={cn(PANEL_CARD, 'overflow-hidden')}>
                                    <div className="flex min-w-0 items-center gap-3 border-b p-3">
                                        <IdentityMark scope={scope} identity={identities[scope]} size="md" />
                                        <span className="min-w-0">
                                            <span dir="auto" className="block truncate text-sm font-medium text-foreground">
                                                {identities[scope].name}
                                            </span>
                                            {identities[scope].detail && <span className="block truncate text-xs text-muted-foreground">{identities[scope].detail}</span>}
                                        </span>
                                    </div>
                                    <div className="divide-y">
                                        {entries
                                            .filter(entry => entry.scope === scope)
                                            .flatMap(entry => subEntries(entry) ?? [entry])
                                            .map(entry => (
                                                <PhoneRow key={entry.id} entry={entry} onSelect={() => onSelect(entry.id)} />
                                            ))}
                                    </div>
                                </div>
                                {scope === 'account' && <SignOutButton onSignOut={onSignOut} className="mt-1" />}
                            </section>
                        ))}
                    </div>
                </ScrollFade>
            </PanelSteps>
        </div>
    )
}
