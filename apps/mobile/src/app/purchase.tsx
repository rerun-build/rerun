import { STORE_SLOT_KINDS, type StoreSlotKind } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'

import type { PurchaseKind } from '@/components/billing/PurchaseSheet'
import { StorePurchaseSheet } from '@/components/billing/StorePurchaseSheet'

const KINDS: readonly PurchaseKind[] = ['credit', 'machine', 'storage', 'slot']

// A purchase at the moment of need, as a sheet: `kind` says what, `app` which accounts a slot adds,
// `reason` that a need opened it (credit used up, a full machine) rather than the Subscription page.
export default function PurchaseRoute() {
    const params = useLocalSearchParams<{ kind?: string; app?: string; reason?: string }>()
    const kind = KINDS.find(value => value === params.kind) ?? 'credit'
    // A paid app's screen names its app (`linkedin`), the Subscription page its product kind (`linkedin_slot`).
    const app = STORE_SLOT_KINDS.find((value: StoreSlotKind) => value === params.app || value === `${params.app}_slot`) ?? 'linkedin_slot'
    return <StorePurchaseSheet kind={kind} app={app} reason={params.reason === '1'} onDone={router.back} onClose={router.back} />
}
