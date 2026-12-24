import type { InstalledServiceView, McpServerView } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchInstalledServices } from '@/api/coworker'
import { listMcpServers, removeMcpServer } from '@/api/mcp'
import { uninstallService } from '@/api/services'
import { useAuth } from '@/auth/AuthProvider'
import { CoworkerApps } from '@/components/coworker/CoworkerApps'
import { loadCoworkerDetail, readCoworkerDetails } from '@/data/local-cache'
import { useProfileOfTab } from '@/components/coworker/profile/profile-context'
import { useCoworkerManageLock } from '@/data/useCoworkerAccess'
import { useVaultAccounts } from '@/data/useVaultAccounts'
import { runConnect, runMcpConnect } from '@/lib/oauth-connect'

const keyOf = (app: InstalledServiceView) => app.key ?? app.slug

export default function CoworkerAppsScreen() {
    const { agentId, name } = useProfileOfTab()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.apps')
    const tCommon = useTranslations('mobileCommon')
    const [apps, setApps] = useState<InstalledServiceView[] | null>(() => (me ? (readCoworkerDetails(me.workspace.id, agentId).apps ?? null) : null))
    const [failed, setFailed] = useState(false)
    const [connectingKey, setConnectingKey] = useState<string | null>(null)
    const [servers, setServers] = useState<McpServerView[] | null>(null)
    const [signingInServer, setSigningInServer] = useState<string | null>(null)
    const lock = useCoworkerManageLock(agentId, 'apps.connect')
    const vault = useVaultAccounts(agentId)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id

    const load = useCallback(() => {
        if (!accessToken || !workspaceId) return
        loadCoworkerDetail(workspaceId, agentId, 'apps', () => fetchInstalledServices({ accessToken, workspaceId }, agentId)).then(
            list => {
                setApps(list)
                setFailed(false)
            },
            () => setFailed(true)
        )
        // A server it registered itself (RER-1663): never in the apps. A first read that fails gives an
        // empty list rather than a failed tab, and a failed reload keeps the servers already shown.
        listMcpServers({ accessToken, workspaceId }, agentId).then(setServers, () => setServers(current => current ?? []))
    }, [accessToken, workspaceId, agentId])

    useFocusEffect(load)

    const connect = async (app: InstalledServiceView) => {
        if (!accessToken || !workspaceId || connectingKey || lock.locked) return
        setConnectingKey(keyOf(app))
        const outcome = await runConnect({ accessToken, workspaceId }, agentId, keyOf(app))
        setConnectingKey(null)
        if (outcome.status === 'error') Alert.alert(t('connectFailed', { name: app.name }), outcome.message)
        if (outcome.status === 'connected') load()
    }

    const signInServer = async (server: McpServerView) => {
        if (!accessToken || !workspaceId || signingInServer || lock.locked) return
        setSigningInServer(server.name)
        const outcome = await runMcpConnect({ accessToken, workspaceId }, agentId, server.name)
        setSigningInServer(null)
        if (outcome.status === 'error') Alert.alert(t('connectFailed', { name: server.displayName }), outcome.message)
        if (outcome.status === 'connected') load()
    }

    const removeServer = (server: McpServerView) => {
        if (!accessToken || !workspaceId || lock.locked) return
        Alert.alert(t('server.removeConfirm', { name: server.displayName }), t('server.removeConfirmBody'), [
            { text: tCommon('actions.cancel'), style: 'cancel' },
            {
                text: t('server.remove'),
                style: 'destructive',
                onPress: () =>
                    removeMcpServer({ accessToken, workspaceId }, agentId, server.name).then(
                        () => setServers(current => current?.filter(entry => entry.name !== server.name) ?? null),
                        err => Alert.alert(t('server.removeFailed', { name: server.displayName }), err instanceof Error ? err.message : undefined)
                    ),
            },
        ])
    }

    const remove = (app: InstalledServiceView) => {
        if (!accessToken || !workspaceId) return
        setApps(current => current?.filter(other => keyOf(other) !== keyOf(app)) ?? current)
        uninstallService({ accessToken, workspaceId }, agentId, keyOf(app))
            .then(vault.reload, err => Alert.alert(t('removeFailed', { name: app.name }), err instanceof Error ? err.message : undefined))
            .finally(load)
    }

    return <CoworkerApps apps={apps} servers={servers} signingInServer={signingInServer} onServerSignIn={signInServer} onServerRemove={removeServer} failed={failed} lock={lock} connectingKey={connectingKey} onConnect={connect} vault={vault} onLent={load} onRemove={remove} onAdd={() => router.push({ pathname: '/coworker/[id]/catalog', params: { id: agentId, name } })} onBack={() => router.back()} />
}
