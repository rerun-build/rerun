import { bestEffort, PAID_APP_SLUGS, type PaidAppConnection, type PaidAppSlug } from '@rerun/contracts'
import { useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useState } from 'react'

import { readPaidApp } from '@/api/paid-apps'
import type { Connector } from '@/components/connectors/connectors-model'
import { useConnectors, type ConnectorsDoor } from '@/components/connectors/useConnectors'

// The workspace's add-ons, as the workspace menu of the web lists them: the paid apps it is offered
// (LinkedIn Pro, WhatsApp Pro, Slack Pro), then the apps sold per call on the Rerun credit (X).
export function addOnsOf(connectors: readonly Connector[] | null): Connector[] {
    if (!connectors) return []
    const paid = PAID_APP_SLUGS.flatMap(app => connectors.filter(connector => connector.paidApp === app))
    return [...paid, ...connectors.filter(connector => !connector.paidApp && connector.usagePrice)]
}

export function useAddOns({ vault = true }: { vault?: boolean } = {}): { door: ConnectorsDoor; addOns: Connector[] | null } {
    const door = useConnectors(null, { vault })
    const addOns = useMemo(() => (door.connectors ? addOnsOf(door.connectors) : null), [door.connectors])
    return { door, addOns }
}

// `running` counts the accounts holding a slot, paused ones included; `signedOut` those the provider
// signed out, to reconnect.
export type AddOnAccounts = { running: number; signedOut: number }

function accountsOf(connections: readonly Pick<PaidAppConnection, 'status'>[]): AddOnAccounts {
    return {
        running: connections.filter(connection => connection.status === 'connected' || connection.status === 'paused').length,
        signedOut: connections.filter(connection => connection.status === 'needs_reconnect').length,
    }
}

// The accounts of each paid app, read again each time the screen comes back on top.
export function useAddOnAccounts(door: ConnectorsDoor, addOns: readonly Connector[] | null): Partial<Record<PaidAppSlug, AddOnAccounts>> {
    const [counts, setCounts] = useState<Partial<Record<PaidAppSlug, AddOnAccounts>>>({})
    const { caller } = door
    const apps = useMemo(() => (addOns ?? []).flatMap(connector => (connector.paidApp ? [connector.paidApp] : [])), [addOns])
    const key = apps.join(',')

    useFocusEffect(
        useCallback(() => {
            if (!caller || !key) return
            let alive = true
            for (const app of key.split(',') as PaidAppSlug[]) {
                bestEffort(
                    readPaidApp(caller, app).then(view => {
                        if (alive) setCounts(previous => ({ ...previous, [app]: accountsOf(view.connections) }))
                    }),
                    'mobile.addOns.readPaidApp'
                )
            }
            return () => {
                alive = false
            }
        }, [caller, key])
    )
    return counts
}
