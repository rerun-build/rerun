import { useCallback } from 'react'

import { useWorkspaceDeviceList, workspaceDeviceList } from '@/components/home/workspace-device-list'

// The coworkers pinned on this phone, per workspace. Nothing on the web pins a coworker, so the order
// stays a preference of the device: no column, no route.
const pinnedCoworkers = workspaceDeviceList('pinned-coworkers')

export function usePinnedAgents() {
    const [pinned, update] = useWorkspaceDeviceList(pinnedCoworkers)

    const pin = useCallback((id: string) => update(current => [...current.filter(entry => entry !== id), id]), [update])
    const unpin = useCallback((id: string) => update(current => current.filter(entry => entry !== id)), [update])
    const reorder = useCallback((ids: string[]) => update(() => ids), [update])

    return { pinned, pin, unpin, reorder }
}
