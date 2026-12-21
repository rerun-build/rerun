import { router, useLocalSearchParams } from 'expo-router'

import { isPaidAppSlug } from '@/components/paid-apps/paid-app-model'
import { PaidAppScreen } from '@/components/paid-apps/PaidAppScreen'

// A paid app (LinkedIn Pro, WhatsApp Pro, Slack Pro), from the Vault or, with `agent`, for one coworker.
// `icon` is the catalog's logo of the app, which the hub's answer does not carry.
export default function PaidAppRoute() {
    const { app, agent, icon } = useLocalSearchParams<{ app?: string; agent?: string; icon?: string }>()
    if (!isPaidAppSlug(app)) return null
    return <PaidAppScreen app={app} agentId={agent ?? null} icon={icon ?? null} onClose={() => router.back()} />
}
