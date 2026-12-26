'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { agentKindPolicy } from '@rerun/contracts'
import { addCoworkerToTelegramAction, disconnectAppConnectionAction, getAppsOverviewAction } from '@/app/api/_actions/apps.actions'
import type { TelegramCoworker } from '@/components/apps/TelegramViews'
import { usePaidAppSlots } from '@/components/apps/usePaidAppSlots'
import { TelegramDialogView, type TelegramScreen } from '@/components/dialogs/TelegramDialogView'
import { useErrorText } from '@/hooks/useErrorText'
import type { AppConnectionView, AppsOverview } from '@/lib/apps/types'
import { useBoardStore } from '@/stores/board.store'
import { usePaidAppsStore } from '@/stores/paid-apps.store'

const SLUG = 'telegram'
const ACCOUNTS: TelegramScreen = { kind: 'accounts' }

export function TelegramDialog() {
    const errorText = useErrorText()
    const open = usePaidAppsStore(s => s.openSlug === SLUG)
    const reconnectId = usePaidAppsStore(s => s.reconnectId)
    const intro = usePaidAppsStore(s => s.intro)
    const leaveIntro = usePaidAppsStore(s => s.leaveIntro)
    const closeApp = usePaidAppsStore(s => s.closeApp)
    const bumpRevision = usePaidAppsStore(s => s.bumpRevision)
    const agents = useBoardStore(s => s.agents)

    const [overview, setOverview] = useState<AppsOverview | null>(null)
    const [screen, setScreen] = useState<TelegramScreen>(ACCOUNTS)
    const [pending, setPending] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)

    const load = useCallback(async () => {
        const result = await getAppsOverviewAction(SLUG)
        if (!result.ok) {
            setError(errorText(result))
            return null
        }
        setOverview(result.value)
        return result.value
    }, [errorText])

    // A Telegram chat is shared by everyone in it: the Chief of Staff, held per member, never gets a bot.
    const onTelegram = useMemo(() => new Set((overview?.connections ?? []).flatMap(connection => connection.agents.map(agent => agent.id))), [overview])
    const candidates = useMemo(
        () => agents.filter(agent => !onTelegram.has(agent.id) && agentKindPolicy(agent.kind ?? 'coworker').conversations !== 'per-member').map(agent => ({ id: agent.id, name: agent.name })),
        [agents, onTelegram],
    )

    const close = (next: boolean) => {
        if (next) return
        closeApp()
        setOverview(null)
        setError(null)
        setScreen(ACCOUNTS)
    }

    const startConnect = () => {
        setError(null)
        leaveIntro()
        setScreen({ kind: 'pick' })
    }

    const pick = (coworker: TelegramCoworker) => {
        setError(null)
        setScreen({ kind: 'token', coworker })
    }

    // A bot BotFather revoked: the same coworker, a new token.
    const reconnect = useCallback((connection: AppConnectionView) => {
        const agent = connection.agents[0]
        if (!agent) return
        setError(null)
        setScreen({ kind: 'token', coworker: { id: agent.id, name: agent.name }, reconnect: true })
    }, [])

    const submitToken = async (pasted: string) => {
        if (screen.kind !== 'token') return
        const { coworker } = screen
        setPending('token')
        setError(null)
        const result = await addCoworkerToTelegramAction(coworker.id, pasted)
        setPending(null)
        if (!result.ok) {
            setError(errorText(result))
            if (result.reason === 'needs_slot' || result.reason === 'not_entitled' || result.reason === 'paused') setScreen(ACCOUNTS)
            return
        }
        bumpRevision()
        void load()
        setScreen({ kind: 'ready', coworker, username: result.value.username })
    }

    const remove = async (connection: AppConnectionView) => {
        setPending(connection.id)
        const result = await disconnectAppConnectionAction(SLUG, connection.id)
        setPending(null)
        if (!result.ok) return setError(errorText(result))
        bumpRevision()
        await load()
    }

    // Opened on a bot to reconnect (from the Vault): straight to its token once the list is read.
    useEffect(() => {
        if (!open) return
        let active = true
        void getAppsOverviewAction(SLUG).then(result => {
            if (!active) return
            if (!result.ok) return setError(errorText(result))
            setOverview(result.value)
            const target = reconnectId ? result.value.connections.find(connection => connection.id === reconnectId) : undefined
            if (target && !result.value.paused) reconnect(target)
        })
        return () => {
            active = false
        }
    }, [open, reconnectId, errorText, reconnect])

    const { addSlot, removeSlot } = usePaidAppSlots(SLUG, { load, setPending, setError })

    return (
        <TelegramDialogView
            open={open}
            onOpenChange={close}
            overview={overview}
            intro={intro}
            candidates={candidates}
            screen={screen}
            pending={pending}
            error={error}
            onConnectStart={startConnect}
            onPick={pick}
            onSubmitToken={pasted => void submitToken(pasted)}
            onReconnect={reconnect}
            onDisconnect={connection => void remove(connection)}
            onAddSlot={addSlot}
            onRemoveSlot={removeSlot}
            onBack={() => {
                setError(null)
                setScreen(screen.kind === 'token' && !screen.reconnect ? { kind: 'pick' } : ACCOUNTS)
            }}
            onDone={() => setScreen(ACCOUNTS)}
        />
    )
}
