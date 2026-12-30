'use client'

import { useTranslations } from 'next-intl'

import type { AddonView } from '@/components/addons/addon'
import { AddonIcon } from '@/components/addons/AddonIcon'
import { useAddonText } from '@/components/addons/useAddonText'

import { TILE, TileFace } from './AppTiles'

/** An add-on the coworker works with, on top of its apps: a click opens its settings for this coworker. */
export function AddonTile({ addon, coworkerId, onOpen }: { addon: AddonView; coworkerId: string; onOpen: () => void }) {
    const t = useTranslations('agent.agentPanelServices')
    const { t: tAddons, name, accountName } = useAddonText()
    const rows = addon.coworkers.filter(row => row.id === coworkerId)
    const held = addon.accounts.filter(account => rows.some(row => row.accountId === account.id))
    const signedOut = held.some(account => account.status === 'signedOut')
    const own = held.length > 1 ? t('accounts', { count: held.length }) : held.length === 1 ? accountName(addon, held[0]) : (rows[0]?.detail ?? addon.base ?? ' ')
    const line = signedOut ? tAddons('connection.signedOut') : own
    return (
        <button type="button" onClick={onOpen} className={TILE}>
            <TileFace icon={<AddonIcon slug={addon.slug} size="sm" />} name={name(addon)} line={line} status={signedOut ? 'needs_auth' : 'active'} statusLabel={tAddons(signedOut ? 'connection.signedOut' : 'connection.connected')} />
        </button>
    )
}
