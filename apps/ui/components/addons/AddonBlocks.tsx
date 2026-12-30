'use client'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { UsersIcon } from '@/lib/icons'
import { CoworkerFace } from '@rerun/ui/inbox'
import { COWORKER_IS_ACCOUNT, rowKey, withMember, type AddonBlockProps, type AddonView } from './addon'
import { useAddonText } from './useAddonText'

// The account a row acts with, said only when the add-on has several to tell apart.
export function useAccountOfRow(addon: AddonView) {
    const { accountName } = useAddonText()
    if (COWORKER_IS_ACCOUNT.includes(addon.slug) || addon.accounts.length < 2) return () => undefined
    return (accountId: string | undefined) => {
        const account = addon.accounts.find(item => item.id === accountId)
        return account && accountName(addon, account)
    }
}

// Who uses the add-on, ticked in one menu, account by account when there are several. A coworker of Slack
// or Telegram comes with its own account, from the connection.
export function CoworkerPicker({ addon, onChange }: AddonBlockProps) {
    const { t } = useAddonText()
    const accountOf = useAccountOfRow(addon)
    if (addon.everyCoworker || COWORKER_IS_ACCOUNT.includes(addon.slug)) return null
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline">
                    <UsersIcon />
                    {t('coworkers.title')}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-w-72 min-w-52">
                {addon.accounts.map(account => {
                    const label = accountOf(account.id)
                    return (
                        <DropdownMenuGroup key={account.id}>
                            {label && <DropdownMenuLabel className="truncate">{label}</DropdownMenuLabel>}
                            {addon.team.map(member => {
                                const row = addon.coworkers.find(coworker => rowKey(coworker) === rowKey({ id: member.id, accountId: account.id }))
                                return (
                                    <DropdownMenuCheckboxItem key={member.id} checked={!!row} disabled={member.locked || row?.locked} onSelect={event => event.preventDefault()} onCheckedChange={on => onChange(withMember(addon, member, on, account.id))}>
                                        <CoworkerFace agentId={member.id} size={20} />
                                        <span className="truncate">{member.name}</span>
                                    </DropdownMenuCheckboxItem>
                                )
                            })}
                        </DropdownMenuGroup>
                    )
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

export function CoworkersBlock({ addon, onChange }: AddonBlockProps) {
    const { t } = useAddonText()
    const accountOf = useAccountOfRow(addon)
    return (
        <PanelSection label={t('coworkers.title')} aside={<CoworkerPicker addon={addon} onChange={onChange} />}>
            {addon.coworkers.length > 0 && (
                <PanelList>
                    {addon.coworkers.map(coworker => (
                        <PanelRow key={rowKey(coworker)} leading={<CoworkerFace agentId={coworker.id} size={32} />} title={coworker.name} description={accountOf(coworker.accountId)} />
                    ))}
                </PanelList>
            )}
        </PanelSection>
    )
}

export function CostBlock({ addon }: { addon: AddonView }) {
    const { t, cost } = useAddonText()
    if (!addon.cost) return null
    return (
        <PanelSection label={t('cost.title')}>
            <PanelList>
                {addon.cost.kind === 'credits' ? (
                    addon.cost.rates.map(rate => (
                        <PanelRow
                            key={rate.key}
                            title={t(`cost.rates.${rate.key}`)}
                            actions={<span className="text-sm text-muted-foreground tabular-nums">{t('cost.credit', { credits: Math.round(rate.credits * 10) / 10 })}</span>}
                        />
                    ))
                ) : (
                    <PanelRow title={cost(addon.cost)} />
                )}
            </PanelList>
        </PanelSection>
    )
}
