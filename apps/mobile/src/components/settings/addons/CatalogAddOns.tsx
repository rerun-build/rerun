import { PAID_APP_SLUGS } from '@rerun/contracts'
import { useTranslations } from 'use-intl'

import type { Connector } from '@/components/connectors/connectors-model'
import { ConnectorList } from '@/components/connectors/ConnectorRow'
import { openConnector } from '@/components/connectors/door-actions'
import { useConnectors } from '@/components/connectors/useConnectors'
import { Skeleton } from '@/components/ui/Skeleton'

// The paid apps the workspace is offered, then the apps sold per call on the Rerun credit (X).
export function addOnsOf(connectors: readonly Connector[]): Connector[] {
    const paid = PAID_APP_SLUGS.flatMap(app => connectors.filter(connector => connector.paidApp === app))
    return [...paid, ...connectors.filter(connector => !connector.paidApp && connector.usagePrice)]
}

// On a hub older than Settings › Add-ons, the ones its catalog holds: each opens where it is connected.
export function CatalogAddOns() {
    const t = useTranslations('mobileSettings.addOns')
    const door = useConnectors(null)
    if (!door.connectors) return <Skeleton style={{ height: 256, borderRadius: 18 }} />
    return <ConnectorList connectors={addOnsOf(door.connectors)} stateOf={connector => ({ action: 'open', detail: { text: t(`hint.${connector.paidApp ?? 'x'}`), tone: 'muted' } })} onOpen={connector => openConnector(door, null, connector)} />
}
