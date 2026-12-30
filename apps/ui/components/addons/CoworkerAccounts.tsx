'use client'

import { AppAccountCard } from '@/components/services/AppAccountCard'
import { PanelSection } from '@/components/ui/panel-list'
import { cn } from '@/lib/utils'
import { ADDON_EVENTS, rowKey, withEvent, withMember, type AddonBlockProps, type AddonMember } from './addon'
import { AddAccount, ReconnectButton, useLockReason } from './AddonConnection'
import { useAddonText } from './useAddonText'
import { useWakeLock } from './WakeBlocks'

// The accounts one coworker may act with, for an add-on that lends them and wakes it: each account holds
// its own events, so a switch is always read under the account it belongs to.
export function CoworkerAccounts({ addon, coworker, onChange }: AddonBlockProps & { coworker: AddonMember }) {
    const { t, accountName } = useAddonText()
    const lockReason = useLockReason()
    const wakeLock = useWakeLock()
    return (
        <PanelSection label={t('connection.title')} aside={<AddAccount addon={addon} />}>
            <div className="space-y-3">
                {addon.accounts.map(account => {
                    const key = { id: coworker.id, accountId: account.id }
                    const row = addon.coworkers.find(item => rowKey(item) === rowKey(key))
                    const name = accountName(addon, account)
                    return (
                        <AppAccountCard
                            key={account.id}
                            name={name}
                            description={account.status === 'connected' ? undefined : <span className={cn(account.status === 'signedOut' && 'text-warning')}>{t(`connection.${account.status}`)}</span>}
                            checked={!!row}
                            lockedReason={lockReason(coworker.locked || row?.locked)}
                            wake={{
                                title: t('wake.title'),
                                label: t('wake.ofAccount', { account: name }),
                                lockedReason: wakeLock(addon, row ?? coworker),
                                events: ADDON_EVENTS[addon.slug].map(event => ({ ...event, title: t(`wake.events.${event.key}`), on: !!row?.events.includes(event.key) })),
                            }}
                            onToggle={on => onChange(withMember(addon, coworker, on, account.id))}
                            onEvent={(event, on) => onChange(withEvent(addon, key, event, on))}
                        >
                            {account.status === 'signedOut' && <ReconnectButton addon={addon} account={account} />}
                        </AppAccountCard>
                    )
                })}
            </div>
        </PanelSection>
    )
}
