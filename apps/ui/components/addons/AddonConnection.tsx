'use client'

import { AccountAvatar } from '@/components/apps/PaidAppViews'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ChevronDownIcon, ChevronRightIcon, EllipsisIcon, GlobeIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { CoworkerFace } from '@rerun/ui/inbox'
import { StatusDot } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useAddonActions } from './addon-actions'
import { COWORKER_IS_ACCOUNT, withMember, type AddonAccount, type AddonAccountStatus, type AddonBlockProps, type AddonMember, type AddonView } from './addon'
import { useAddonText } from './useAddonText'

const STATUS_TONE = { connected: 'success', signedOut: 'destructive', paused: 'muted', connecting: 'muted' } as const satisfies Record<AddonAccountStatus, string>

export const RowChevron = () => <ChevronRightIcon className="size-4 text-muted-foreground rtl:rotate-180" />

export const FoldChevron = ({ open }: { open: boolean }) => <ChevronDownIcon className={cn('size-4 text-muted-foreground transition-transform duration-(--motion-fast) ease-standard', open && 'rotate-180')} />

// Why the caller may not change something, said where it would.
export function useLockReason() {
    const t = useTranslations('errors')
    return (locked: boolean | undefined) => (locked ? t('missingPermission') : undefined)
}

function AccountStatus({ status }: { status: AddonAccountStatus }) {
    const { t } = useAddonText()
    return (
        <span className="flex items-center gap-1.5 pe-1 text-xs text-muted-foreground">
            <StatusDot tone={STATUS_TONE[status]} />
            <span className="@max-sm/addon:sr-only">{t(`connection.${status}`)}</span>
        </span>
    )
}

export function ReconnectButton({ addon, account }: { addon: AddonView; account: AddonAccount }) {
    const { t } = useAddonText()
    const { reconnect } = useAddonActions()
    const locked = addon.locked?.connection || account.locked
    const reason = useLockReason()(locked)
    return (
        <TooltipDisabledReason reason={reason}>
            <Button size="xs" variant="outline" disabled={locked} onClick={() => reconnect(addon, account)}>
                {t('connection.reconnect')}
            </Button>
        </TooltipDisabledReason>
    )
}

export function AccountMenu({ name, action = 'disconnect', disabled, onSelect }: { name: string; action?: 'disconnect' | 'openInVault'; disabled?: boolean; onSelect: () => void }) {
    const { t } = useAddonText()
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" className="text-muted-foreground" disabled={disabled} aria-label={t('connection.options', { name })}>
                    <EllipsisIcon />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onSelect}>{t(`connection.${action}`)}</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

function AccountRow({ addon, account }: { addon: AddonView; account: AddonAccount }) {
    const { accountName } = useAddonText()
    const { disconnect } = useAddonActions()
    const locked = addon.locked?.connection || account.locked
    const name = accountName(addon, account)
    return (
        <PanelRow
            leading={account.coworkerId ? <CoworkerFace agentId={account.coworkerId} size={32} /> : <AccountAvatar name={name.replace(/^@/, '')} />}
            title={name}
            actions={
                <>
                    <AccountStatus status={account.status} />
                    {account.status === 'signedOut' && <ReconnectButton addon={addon} account={account} />}
                    {!locked && <AccountMenu name={name} action={addon.slug === 'x' ? 'openInVault' : 'disconnect'} onSelect={() => disconnect(addon, account)} />}
                </>
            }
        />
    )
}

export function AddAccount({ addon }: { addon: AddonView }) {
    const { t } = useAddonText()
    const { connect } = useAddonActions()
    const locked = addon.locked?.connection
    const reason = useLockReason()(locked)
    return (
        <TooltipDisabledReason reason={reason}>
            <Button size="sm" variant="outline" disabled={locked} onClick={() => connect(addon)}>
                <PlusIcon />
                {t('connection.add')}
            </Button>
        </TooltipDisabledReason>
    )
}

export function ConnectionBlock({ addon }: { addon: AddonView }) {
    const { t } = useAddonText()
    const { openDomain } = useAddonActions()
    if (addon.accounts.length === 0) return null
    if (addon.slug === 'email')
        return (
            <PanelSection label={t('connection.title')}>
                <PanelList>
                    {addon.accounts.map(account => (
                        <PanelRow
                            key={account.id}
                            className="min-h-16"
                            icon={GlobeIcon}
                            title={<span className="font-mono">{account.name}</span>}
                            onClick={openDomain}
                            actions={
                                <>
                                    <AccountStatus status={account.status} />
                                    {openDomain && <RowChevron />}
                                </>
                            }
                        />
                    ))}
                </PanelList>
            </PanelSection>
        )
    return (
        <PanelSection label={t('connection.title')} aside={<AddAccount addon={addon} />}>
            <PanelList>
                {addon.accounts.map(account => (
                    <AccountRow key={account.id} addon={addon} account={account} />
                ))}
            </PanelList>
        </PanelSection>
    )
}

// The connection seen from one coworker: which of the accounts it acts with. Its own Slack app or
// Telegram bot is its account, and its address is its own.
export function ConnectionOfOne({ addon, coworker, onChange }: AddonBlockProps & { coworker: AddonMember }) {
    const { t, accountName } = useAddonText()
    const lockReason = useLockReason()
    if (addon.slug === 'email') {
        const address = addon.coworkers.find(row => row.id === coworker.id)?.detail
        return address ? (
            <PanelSection label={t('connection.title')}>
                <PanelRow className="min-h-16" icon={GlobeIcon} title={<span className="font-mono">{address}</span>} />
            </PanelSection>
        ) : null
    }
    if (addon.accounts.length === 0) return null
    if (COWORKER_IS_ACCOUNT.includes(addon.slug)) {
        const own = addon.accounts.filter(account => account.coworkerId === coworker.id)
        return (
            <PanelSection label={t('connection.title')}>
                <PanelList>
                    {own.map(account => (
                        <AccountRow key={account.id} addon={addon} account={account} />
                    ))}
                </PanelList>
            </PanelSection>
        )
    }
    return (
        <PanelSection label={t('connection.title')} aside={<AddAccount addon={addon} />}>
            <PanelList>
                {addon.accounts.map(account => {
                    const row = addon.coworkers.find(item => item.id === coworker.id && item.accountId === account.id)
                    const name = accountName(addon, account)
                    return (
                        <PanelToggle
                            key={account.id}
                            leading={<AccountAvatar name={name.replace(/^@/, '')} />}
                            title={name}
                            description={account.status === 'connected' ? undefined : t(`connection.${account.status}`)}
                            checked={!!row}
                            onCheckedChange={on => onChange(withMember(addon, coworker, on, account.id))}
                            disabledReason={lockReason(coworker.locked || row?.locked)}
                        >
                            {account.status === 'signedOut' && <ReconnectButton addon={addon} account={account} />}
                        </PanelToggle>
                    )
                })}
            </PanelList>
        </PanelSection>
    )
}
