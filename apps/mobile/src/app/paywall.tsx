import { router, useLocalSearchParams } from 'expo-router'

import type { PaywallContext } from '@/components/billing/Paywall'
import { PaywallScreen } from '@/components/billing/PaywallScreen'

const CONTEXTS: readonly PaywallContext[] = ['onboarding', 'upgrade', 'trial-ended']

// The paywall over the app: from the trial's line of the Home, a paused coworker, the Subscription page.
export default function PaywallRoute() {
    const params = useLocalSearchParams<{ context?: string }>()
    const context = CONTEXTS.find(value => value === params.context) ?? 'upgrade'
    return <PaywallScreen context={context} closable onClose={router.back} onDone={router.back} />
}
