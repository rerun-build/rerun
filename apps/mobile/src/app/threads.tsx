import { FOREMAN_AGENT_ID, ROUTE_ID_PATTERN } from '@rerun/contracts'
import { Redirect, useLocalSearchParams } from 'expo-router'

import { ThreadsSheet } from '@/components/chat/threads/ThreadsSheet'
import { SheetChrome } from '@/components/layout/SheetChrome'

// `to` names the coworker, the Foreman when it is left out; `name` is how the General calls it.
export default function Threads() {
    const { to, name } = useLocalSearchParams<{ to?: string; name?: string }>()
    if (to !== undefined && !ROUTE_ID_PATTERN.test(to)) return <Redirect href="/" />
    return (
        <>
            <ThreadsSheet agentId={to ?? FOREMAN_AGENT_ID} name={name ?? ''} />
            <SheetChrome />
        </>
    )
}
