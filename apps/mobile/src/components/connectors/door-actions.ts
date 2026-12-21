import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useRef } from 'react'

import { useAuth } from '@/auth/AuthProvider'
import { LAST_CONVERSATION } from '@/components/chat/conversation-pages'
import { supportAction } from '@/components/home/account-actions'
import { foremanLabel, useChiefOfStaff, useForemanName } from '@/data/useForemanName'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'

import { paidAppScreen } from '@/components/paid-apps/paid-app-model'

import type { Connector } from './connectors-model'
import type { ConnectorsCoworker } from './ConnectorsScreen'
import type { ConnectorsDoor } from './useConnectors'

// The coworker a door opens for, drawn in its header and named in its sheets.
export function useDoorCoworker(agentId: string | null, knownName = ''): ConnectorsCoworker | null {
    const agents = useWorkspaceAgents()
    const foremanName = useForemanName()
    return useMemo(() => {
        if (!agentId) return null
        if (agentId === FOREMAN_AGENT_ID) return { id: agentId, kind: 'foreman', name: foremanLabel(foremanName), status: 'idle' }
        const agent = agents?.find(candidate => candidate.id === agentId)
        return { id: agentId, kind: 'coworker', name: agent?.name || knownName, status: agent?.status ?? 'idle' }
    }, [agentId, agents, foremanName, knownName])
}

// What "Missing an app?" and a search without a match offer: the support of the workspace (Rerun's, or
// the organization's), and the Chief of Staff, which can plug in an MCP server of its own.
export function useAskForApp(): { askRerun: (() => void) | null; askChief: (() => void) | null } {
    const { me } = useAuth()
    const chiefOfStaff = useChiefOfStaff()
    const askRerun = supportAction(me)
    return { askRerun, askChief: chiefOfStaff ? () => router.push({ pathname: '/chat/[id]', params: { id: LAST_CONVERSATION } }) : null }
}

// Reads the door again each time the screen comes back on top (a sheet closed over it), not on its
// first showing, which its own read covers.
export function useReloadOnReturn(reload: () => void) {
    const shown = useRef(false)
    useFocusEffect(
        useCallback(() => {
            if (shown.current) reload()
            shown.current = true
        }, [reload])
    )
}

// A row of the catalog opened, from either door. A paid app opens its own screen, with its accounts. From the Vault, what it holds of the app opens that
// entry; from a coworker, an app it has opens its apps. The rest opens the app's "Connect" sheet.
export function openConnector(door: Pick<ConnectorsDoor, 'entriesOf'>, agentId: string | null, connector: Connector, coworkerName = '') {
    if (connector.paidApp) return router.push(paidAppScreen(connector.paidApp, { agentId, icon: connector.icon }))
    if (agentId) {
        if (connector.installStatus === 'active') return router.dismissTo({ pathname: '/coworker/[id]', params: { id: agentId } })
        return router.push({ pathname: '/connectors/connect', params: { slug: connector.slug, agent: agentId, name: coworkerName } })
    }
    const held = door.entriesOf(connector.slug).find(entry => entry.state !== 'toConnect')
    if (held) return router.push({ pathname: '/connectors/entry', params: { id: held.id } })
    router.push({ pathname: '/connectors/connect', params: { slug: connector.slug } })
}
