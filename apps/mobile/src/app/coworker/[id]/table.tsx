import type { CoworkerTable as CoworkerTableView } from '@rerun/contracts'
import { useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'

import { fetchCoworkerTable } from '@/api/coworker'
import { useAuth } from '@/auth/AuthProvider'
import { CoworkerTable } from '@/components/coworker/CoworkerTable'

export default function CoworkerTableScreen() {
    const { id: agentId, table, scope = 'agent' } = useLocalSearchParams<{ id: string; table: string; scope?: CoworkerTableView['scope'] }>()
    const { session, me } = useAuth()
    const [view, setView] = useState<CoworkerTableView | null>(null)
    const [failed, setFailed] = useState(false)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        fetchCoworkerTable({ accessToken, workspaceId }, agentId, table, scope).then(setView, () => setFailed(true))
    }, [accessToken, workspaceId, agentId, table, scope])

    return <CoworkerTable table={table} view={view} failed={failed} />
}
