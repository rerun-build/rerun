import { coworkersUsing, type AddonSummary } from '@rerun/contracts'
import { router } from 'expo-router'
import { Fragment } from 'react'
import { useTranslations } from 'use-intl'

import type { RowState } from '@/components/connectors/connectors-model'
import { ConnectorRow, ROW_INSET } from '@/components/connectors/ConnectorRow'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { Card, Separator } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'

import { signedOutCount } from './add-ons'
import { AddOnLogo } from './AddOnLogo'
import { CatalogAddOns } from './CatalogAddOns'
import { openAddOnAccount, useAddOns } from './useAddOns'

const LOGO = 40

// The workspace's add-ons, as in Settings › Add-ons of the web: one not connected yet opens where its
// account is connected, the others their coworkers and what wakes them. X has its rates to read first.
export function AddOnsScreen() {
    const t = useTranslations('mobileSettings.addOns')
    const { addOns, unknown } = useAddOns()

    const stateOf = (addOn: AddonSummary): RowState => {
        const signedOut = signedOutCount(addOn)
        if (signedOut > 0) return { action: 'open', detail: { text: t('signedOut', { count: signedOut }), tone: 'destructive' } }
        const text = addOn.machine === 'off' ? t('machineOff') : addOn.connected && !addOn.machine ? t('coworkers', { count: coworkersUsing(addOn) }) : t(`hint.${addOn.slug}`)
        return { action: 'open', detail: { text, tone: 'muted' } }
    }
    const open = (addOn: AddonSummary) => (addOn.connected || addOn.machine || addOn.cost?.kind === 'credits' ? router.push({ pathname: '/settings/add-ons/[slug]', params: { slug: addOn.slug } }) : openAddOnAccount(addOn))

    return (
        <SettingsSheet title={t('title')}>
            {unknown ? (
                <CatalogAddOns />
            ) : !addOns ? (
                <Skeleton style={{ height: 448, borderRadius: 18 }} />
            ) : (
                <Card>
                    {addOns.map((addOn, index) => (
                        <Fragment key={addOn.slug}>
                            {index > 0 && <Separator inset={ROW_INSET} />}
                            <ConnectorRow connector={{ name: t(`name.${addOn.slug}`), icon: null }} logo={<AddOnLogo slug={addOn.slug} size={LOGO} />} aside={addOn.cost ? t(`cost.${addOn.cost.kind}`) : undefined} state={stateOf(addOn)} onPress={() => open(addOn)} />
                        </Fragment>
                    ))}
                </Card>
            )}
        </SettingsSheet>
    )
}
