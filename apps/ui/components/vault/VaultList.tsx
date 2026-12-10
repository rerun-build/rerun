'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { Group } from '@/components/connections/AiProvidersPanel'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { PlusIcon } from '@/lib/icons'
import { ScrollFade } from '@rerun/ui/primitives'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { PanelRow } from '@/components/ui/panel-row'
import { cn } from '@/lib/utils'
import { useUsedByText, VaultCoworkerFaces, type VaultUsage } from './VaultCoworkerFaces'
import { usedBySummary } from './vault-text'

type IconSize = 'xs' | 'sm' | 'md'

// One line of the Vault, whatever it holds: an app account (paid ones included), an MCP server or a
// secret. `app` is what it is, `account` which one: the name it was given, else the one its sign-in reported.
export type VaultListItem = {
    key: string
    group: 'apps' | 'others'
    appKey: string
    app: string
    account: string | undefined
    kindLabel?: string
    icon: (size: IconSize) => ReactNode
    status: ReactNode
    // Signed out, not set up, or broken since: the account needs a person.
    attention: boolean
    usage: VaultUsage
    onOpen: () => void
}

// The list of a narrow screen, where the side menu has no room: one card per app, its accounts under
// it, each with who holds it.
export function VaultList({ items }: { items: VaultListItem[] }) {
    const t = useTranslations('vault')
    const apps = groupByApp(items.filter(item => item.group === 'apps'))
    const others = items.filter(item => item.group === 'others')

    return (
        <div className="space-y-5">
            {apps.length > 0 && (
                <Group title={t('groups.apps')}>
                    {apps.map(accounts =>
                        accounts.length === 1 ? (
                            <VaultAccountRow key={accounts[0].key} item={accounts[0]} title={accounts[0].app} description={accounts[0].account} />
                        ) : (
                            <div key={accounts[0].appKey} className={cn(PANEL_CARD, 'overflow-hidden')}>
                                <div className="flex items-center gap-3 px-3 pt-3 pb-2">
                                    {accounts[0].icon('sm')}
                                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{accounts[0].app}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground">{t('list.accounts', { count: accounts.length })}</span>
                                </div>
                                <div className="divide-y divide-border border-t">
                                    {accounts.map(item => (
                                        <button key={item.key} type="button" onClick={item.onOpen} className="flex w-full min-w-0 items-center gap-3 py-2.5 ps-14 pe-3 text-start transition-colors hover:bg-accent/30 focus-visible:bg-accent/30 focus-visible:outline-none">
                                            <AccountName name={item.account} />
                                            <HeldBy item={item} />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ),
                    )}
                </Group>
            )}
            {others.length > 0 && (
                <Group title={t('list.others')}>
                    {others.map(item => (
                        <VaultAccountRow key={item.key} item={item} title={item.app} description={item.kindLabel} />
                    ))}
                </Group>
            )}
        </div>
    )
}

// The Vault as a dialog with a menu at its side, like the Settings. Add on top, the accounts that need
// a hand first, then every account on two lines: its name, then its app and who holds it.
export function VaultAsideNav({ items, activeKey, adding, addReason, onAdd }: { items: VaultListItem[]; activeKey: string | null; adding: boolean; addReason?: string; onAdd: () => void }) {
    const t = useTranslations('vault')
    const apps = groupByApp(items.filter(item => item.group === 'apps')).flat()
    const others = items.filter(item => item.group === 'others')
    const attention = items.filter(item => item.attention)
    const row = (item: VaultListItem, key = item.key) => <AsideTwoLines key={key} item={item} selected={!adding && item.key === activeKey} />

    return (
        <nav className="flex min-h-0 flex-col border-e bg-muted/30">
            <div className="shrink-0 border-b p-2">
                <TooltipDisabledReason reason={addReason}>
                    <Button size="sm" variant="outline" className="w-full" disabled={!!addReason} onClick={onAdd}>
                        <PlusIcon />
                        {t('add')}
                    </Button>
                </TooltipDisabledReason>
            </div>
            <ScrollFade className="min-h-0 flex-1">
                <div className="flex flex-col gap-5 p-2 pt-4">
                    {attention.length > 0 && <AsideSection title={t('list.attention')}>{attention.map(item => row(item, `attention-${item.key}`))}</AsideSection>}
                    {apps.length > 0 && <AsideSection title={t('groups.apps')}>{apps.map(item => row(item))}</AsideSection>}
                    {others.length > 0 && <AsideSection title={t('list.others')}>{others.map(item => row(item))}</AsideSection>}
                </div>
            </ScrollFade>
        </nav>
    )
}

function AsideSection({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-0.5">
            <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{title}</p>
            {children}
        </section>
    )
}
const ASIDE_ROW = 'flex w-full min-w-0 items-center gap-2 rounded-md pe-2 text-start text-sm transition-colors'
const asideTone = (selected: boolean) => (selected ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground')

function AsideTwoLines({ item, selected }: { item: VaultListItem; selected: boolean }) {
    const summary = usedBySummary(item.usage, useUsedByText())
    return (
        <button type="button" aria-current={selected ? 'page' : undefined} onClick={item.onOpen} className={cn(ASIDE_ROW, 'py-1.5 ps-2', asideTone(selected))}>
            {item.icon('sm')}
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{item.account ?? item.app}</span>
                <span className="truncate text-xs font-normal text-muted-foreground">{item.account ? `${item.app} · ${summary}` : summary}</span>
            </span>
            {item.attention && item.status}
        </button>
    )
}
function VaultAccountRow({ item, title, description }: { item: VaultListItem; title: string; description?: string }) {
    return <PanelRow onClick={item.onOpen} leading={item.icon('sm')} title={title} description={description} actions={<HeldBy item={item} />} />
}
function AccountName({ name }: { name: string | undefined }) {
    const t = useTranslations('vault')
    return name ? <span className="min-w-0 flex-1 truncate text-sm">{name}</span> : <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground italic">{t('list.unnamed')}</span>
}
function HeldBy({ item }: { item: VaultListItem }) {
    return (
        <span className="flex shrink-0 items-center gap-2">
            {item.status}
            <VaultCoworkerFaces usage={item.usage} size={22} />
        </span>
    )
}
// The order the side menu shows them in, which picks the account open first.
export function vaultNavOrder(items: VaultListItem[]): VaultListItem[] {
    return [...groupByApp(items.filter(item => item.group === 'apps')).flat(), ...items.filter(item => item.group === 'others')]
}
// The apps in the order of their names, each with its accounts in the order of theirs.
function groupByApp(items: VaultListItem[]): VaultListItem[][] {
    const byApp = new Map<string, VaultListItem[]>()
    for (const item of items) byApp.set(item.appKey, [...(byApp.get(item.appKey) ?? []), item])
    return [...byApp.values()]
        .map(accounts => [...accounts].sort((a, b) => (a.account ?? '').localeCompare(b.account ?? '')))
        .toSorted((a, b) => a[0].app.localeCompare(b[0].app))
}
