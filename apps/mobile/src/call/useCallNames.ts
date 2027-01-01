import { callNames, type InstalledServiceView } from '@rerun/contracts'
import { useEffect, useState } from 'react'

import { fetchInstalledServices } from '@/api/coworker'
import { useAuth } from '@/auth/AuthProvider'
import { loadCoworkerDetail, readCoworkerDetails } from '@/data/local-cache'
import { useBrandName } from '@/data/useBrand'

// The names a call with this coworker is likely to hear, for the microphone to expect them. The apps the phone
// kept serve at once; the fresh list serves from the next time the microphone opens. When it cannot be read, the
// call goes on without it.
export function useCallNames(agentId: string): string[] {
    const { me, session } = useAuth()
    const brand = useBrandName()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [apps, setApps] = useState<InstalledServiceView[]>(() => (workspaceId === undefined ? [] : (readCoworkerDetails(workspaceId, agentId).apps ?? [])))

    useEffect(() => {
        if (!accessToken || workspaceId === undefined) return
        let live = true
        loadCoworkerDetail(workspaceId, agentId, 'apps', () => fetchInstalledServices({ accessToken, workspaceId }, agentId)).then(
            fresh => live && setApps(fresh),
            error => console.warn('[call] apps not read, their names stay unknown to the microphone', error)
        )
        return () => {
            live = false
        }
    }, [accessToken, workspaceId, agentId])

    return callNames(
        brand,
        apps.map(app => app.name)
    )
}
