'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
    addSenderRouteAction,
    cancelAppConnectAction,
    connectWhatsappAction,
    disconnectAppConnectionAction,
    getAppsOverviewAction,
    getSenderRoutingAction,
    getWhatsappChatsAction,
    removeSenderRouteAction,
    setChatAccessAction,
    setSenderRouteAgentAction,
    setUnlistedRouteAction,
    submitAppCheckpointAction,
} from '@/app/api/_actions/apps.actions'
import type { AppConnectionView, AppsOverview, ConnectOutcome } from '@/lib/apps/types'
import type { SenderRoute, SenderRoutingView, UnlistedRoute } from '@/app/api/_services/sender-routes.service'
import type { NewSender } from '@/components/apps/WhatsappRoutingScreen'
import type { WhatsappConnectInput, WhatsappLinkMethod } from '@/components/apps/WhatsappProViews'
import { WhatsappProDialogView, type WhatsappProScreen } from '@/components/dialogs/WhatsappProDialogView'
import { readsChat, type WhatsappChatAccess } from '@/lib/apps/whatsapp/chat-access'
import type { WhatsappChat } from '@/lib/apps/whatsapp/inbox'
import { countryFromLocale } from '@/lib/phone/normalize'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { usePaidAppPoll } from '@/components/apps/usePaidAppPoll'
import { usePaidAppSlots } from '@/components/apps/usePaidAppSlots'

const SLUG = 'whatsapp'
const ACCOUNTS: WhatsappProScreen = { kind: 'accounts' }
const POLL_MS = 3_000
const DEFAULT_CODE_LIFETIME_S = 180

type CheckpointResult = Awaited<ReturnType<typeof submitAppCheckpointAction>>
type RoutingResult = Awaited<ReturnType<typeof getSenderRoutingAction>>
type LinkRequest = WhatsappConnectInput & { reconnect: { id: string; label: string | null } | null }

// On a phone the QR code would be on the very screen that has to scan it.
function preferredMethod(): WhatsappLinkMethod {
    return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches ? 'code' : 'qr'
}

export function WhatsappProDialog() {
    const errorText = useErrorText()
    const open = usePaidAppsStore(s => s.openSlug === SLUG)
    const reconnectId = usePaidAppsStore(s => s.reconnectId)
    const intro = usePaidAppsStore(s => s.intro)
    const leaveIntro = usePaidAppsStore(s => s.leaveIntro)
    const closeApp = usePaidAppsStore(s => s.closeApp)
    const bumpRevision = usePaidAppsStore(s => s.bumpRevision)

    const [overview, setOverview] = useState<AppsOverview | null>(null)
    const [screen, setScreen] = useState<WhatsappProScreen>(ACCOUNTS)
    const [pending, setPending] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [routing, setRouting] = useState<SenderRoutingView | null>(null)
    const [chats, setChats] = useState<WhatsappChat[] | null>(null)
    const [accessDrafts, setAccessDrafts] = useState<Record<string, WhatsappChatAccess>>({})
    // The last access sent for each coworker, read when an answer lands, and the saves one after
    // the other, so the database ends on the last click.
    const lastSentAccess = useRef<Record<string, WhatsappChatAccess>>({})
    const accessSaves = useRef<Promise<unknown>>(Promise.resolve())
    const shownRouting = useMemo(() => (routing && Object.keys(accessDrafts).length ? { ...routing, access: { ...routing.access, ...accessDrafts } } : routing), [routing, accessDrafts])
    const [defaultMethod, setDefaultMethod] = useState<WhatsappLinkMethod>('qr')
    const [defaultCountry] = useState(() => countryFromLocale(typeof navigator === 'undefined' ? undefined : navigator.language))
    // What the link screen was opened with, to ask for a new code or switch method with the same.
    const lastRequest = useRef<LinkRequest | null>(null)

    const load = useCallback(async () => {
        const result = await getAppsOverviewAction(SLUG)
        if (result.ok) setOverview(result.value)
        else setError(errorText(result))
        return result.ok ? result.value : null
    }, [errorText])

    // One checkpoint call at a time: two answers of "connected" landing together would finish the
    // connection twice, and the second one deletes the account.
    const inFlight = useRef<Promise<CheckpointResult> | null>(null)
    const check = useCallback((connectionId: string) => {
        if (inFlight.current) return inFlight.current
        const call = submitAppCheckpointAction(SLUG, connectionId).finally(() => {
            inFlight.current = null
        })
        inFlight.current = call
        return call
    }, [])

    const linking = open && screen.kind === 'link' && !screen.expired ? screen : null
    const linkingId = linking?.connectionId ?? null
    const lifetimeMs = (linking?.link?.expiresInSeconds ?? DEFAULT_CODE_LIFETIME_S) * 1000

    // The phone links in its own time and only Linkup sees it: asked every few seconds, which also
    // brings the QR code WhatsApp renews while it waits. A failed poll stays silent until the code
    // runs out.
    usePaidAppPoll(linkingId, {
        intervalMs: POLL_MS,
        lifetimeMs,
        onExpired: () => setScreen(current => (current.kind === 'link' && current.connectionId === linkingId ? { ...current, expired: true } : current)),
        poll: async waiting => {
            if (!linkingId || inFlight.current) return true
            const result = await check(linkingId).catch(() => null)
            if (!waiting() || !result) return true
            if (!result.ok) {
                if (result.reason !== 'refused') return true
                setError(errorText(result))
                setScreen(current => (current.kind === 'link' ? { ...current, expired: true } : current))
                return false
            }
            const outcome = result.value
            if (outcome.status === 'connected') {
                setScreen({ kind: 'success', label: outcome.label })
                bumpRevision()
                void load()
                return false
            }
            if (outcome.link) {
                const fresh = outcome.link
                setScreen(current => (current.kind === 'link' && current.connectionId === linkingId ? { ...current, link: { ...fresh, pairingCode: fresh.pairingCode ?? current.link?.pairingCode ?? null } } : current))
            }
            return true
        },
    })

    useEffect(() => {
        if (!open) return
        let active = true
        void getAppsOverviewAction(SLUG).then(result => {
            if (!active) return
            if (!result.ok) return setError(errorText(result))
            setOverview(result.value)
            const target = reconnectId ? result.value.connections.find(connection => connection.id === reconnectId) : undefined
            if (target && !result.value.paused) {
                setDefaultMethod(preferredMethod())
                setScreen({ kind: 'connect', reconnect: { id: target.id, label: target.label } })
            }
        })
        return () => {
            active = false
        }
    }, [open, reconnectId, errorText])

    const abandonLink = () => {
        if (screen.kind === 'link') void cancelAppConnectAction(SLUG, screen.connectionId)
    }

    // Everything a closed dialog leaves behind is reset here, so the next opening starts clean.
    const close = (next: boolean) => {
        if (next) return
        abandonLink()
        closeApp()
        setOverview(null)
        setRouting(null)
        setChats(null)
        setAccessDrafts({})
        lastSentAccess.current = {}
        setError(null)
        setScreen(ACCOUNTS)
        lastRequest.current = null
    }

    const settle = async (outcome: ConnectOutcome, request: LinkRequest) => {
        if (outcome.status === 'checkpoint') {
            setScreen({ kind: 'link', connectionId: outcome.connectionId, method: request.method, phoneNumber: request.phoneNumber, link: outcome.link, expired: false })
            return
        }
        setScreen({ kind: 'success', label: outcome.label })
        bumpRevision()
        await load()
    }

    const fail = (message: string, reason?: string) => {
        setError(message)
        if (reason === 'needs_slot' || reason === 'not_entitled' || reason === 'paused') setScreen(ACCOUNTS)
    }

    const requestLink = async (request: LinkRequest) => {
        setPending('connect')
        setError(null)
        // A new code is a new sign-in at Linkup: the one still waiting is dropped first.
        if (screen.kind === 'link') await cancelAppConnectAction(SLUG, screen.connectionId)
        lastRequest.current = request
        const result = await connectWhatsappAction({ phoneNumber: request.phoneNumber, pairingCode: request.method === 'code', ...(request.reconnect ? { connectionId: request.reconnect.id } : {}) })
        setPending(null)
        if (!result.ok) {
            if (screen.kind === 'link') setScreen({ kind: 'connect', reconnect: request.reconnect })
            return fail(errorText(result), result.reason)
        }
        await settle(result.value, request)
    }

    const submitNumber = (input: WhatsappConnectInput) => {
        void requestLink({ ...input, reconnect: screen.kind === 'connect' ? screen.reconnect : null })
    }

    const newCode = () => {
        if (lastRequest.current) void requestLink(lastRequest.current)
    }

    const switchMethod = () => {
        if (lastRequest.current) void requestLink({ ...lastRequest.current, method: lastRequest.current.method === 'qr' ? 'code' : 'qr' })
    }

    const back = () => {
        setError(null)
        if (screen.kind === 'access') return setScreen({ kind: 'routing', connectionId: screen.connectionId, label: screen.label })
        if (screen.kind === 'link') void cancelAppConnectAction(SLUG, screen.connectionId).then(() => load())
        // Picking a coworker for a sender may have given it the account: the list says who uses it.
        if (screen.kind === 'routing') void load()
        setScreen(ACCOUNTS)
    }

    const loadChats = async (connectionId: string) => {
        const result = await getWhatsappChatsAction(connectionId)
        if (result.ok) return setChats(result.value)
        setChats([])
        setError(errorText(result))
    }

    const openRouting = async (connection: AppConnectionView) => {
        setError(null)
        setRouting(null)
        setChats(null)
        setScreen({ kind: 'routing', connectionId: connection.id, label: connection.label })
        void loadChats(connection.id)
        const result = await getSenderRoutingAction(connection.id)
        if (result.ok) setRouting(result.value)
        else setError(errorText(result))
    }

    const openAccess = (agentId: string) => {
        if (screen.kind === 'routing') setScreen({ kind: 'access', connectionId: screen.connectionId, label: screen.label, agentId })
    }

    // Every click sends the whole access: the latest one stays shown until its own answer, so the
    // answer of an earlier click never takes a later one back. A chat no coworker read came without
    // its last words: shown to one now, they are fetched.
    const changeAccess = async (agentId: string, access: WhatsappChatAccess) => {
        if (screen.kind !== 'access') return
        const { connectionId } = screen
        setError(null)
        lastSentAccess.current[agentId] = access
        setAccessDrafts(current => ({ ...current, [agentId]: access }))
        const save = accessSaves.current.then(() => setChatAccessAction(connectionId, agentId, access))
        accessSaves.current = save.catch(() => null)
        const result = await save
        if (lastSentAccess.current[agentId] !== access) return
        delete lastSentAccess.current[agentId]
        setAccessDrafts(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== agentId)))
        if (!result.ok) {
            setError(errorText(result))
            const fresh = await getSenderRoutingAction(connectionId)
            if (fresh.ok) setRouting(fresh.value)
            return
        }
        setRouting(result.value)
        if (chats?.some(chat => chat.last?.masked && readsChat(access, chat.id))) void loadChats(connectionId)
    }

    // Shown as picked straight away, then as the server saved it, or back as it was.
    const saveRouting = async (key: string, optimistic: ((current: SenderRoutingView) => SenderRoutingView) | null, call: () => Promise<RoutingResult>): Promise<boolean> => {
        const before = routing
        setPending(key)
        setError(null)
        if (optimistic) setRouting(current => (current ? optimistic(current) : current))
        const result = await call()
        setPending(null)
        if (result.ok) {
            setRouting(result.value)
            return true
        }
        setRouting(before)
        setError(errorText(result))
        return false
    }

    const addSender = (sender: NewSender) => (screen.kind === 'routing' ? saveRouting('add', null, () => addSenderRouteAction(screen.connectionId, sender)) : Promise.resolve(false))

    const routeAgent = (route: SenderRoute, agentId: string) =>
        void saveRouting(route.id, current => ({ ...current, senders: current.senders.map(other => (other.id === route.id ? { ...other, agentId } : other)) }), () => setSenderRouteAgentAction(route.id, agentId))

    const removeSender = (route: SenderRoute) => void saveRouting(route.id, current => ({ ...current, senders: current.senders.filter(other => other.id !== route.id) }), () => removeSenderRouteAction(route.id))

    const chooseUnlisted = (unlisted: UnlistedRoute) => {
        if (screen.kind === 'routing') void saveRouting('unlisted', current => ({ ...current, unlisted }), () => setUnlistedRouteAction(screen.connectionId, unlisted))
    }

    const disconnect = async (connection: AppConnectionView) => {
        setPending(connection.id)
        const result = await disconnectAppConnectionAction(SLUG, connection.id)
        setPending(null)
        if (!result.ok) return setError(errorText(result))
        bumpRevision()
        await load()
    }

    const { addSlot, removeSlot } = usePaidAppSlots(SLUG, { load, setPending, setError })

    const startConnect = (reconnect: { id: string; label: string | null } | null) => {
        setError(null)
        leaveIntro()
        setDefaultMethod(preferredMethod())
        setScreen({ kind: 'connect', reconnect })
    }

    return (
        <WhatsappProDialogView
            open={open}
            onOpenChange={close}
            overview={overview}
            intro={intro}
            screen={screen}
            pending={pending}
            error={error}
            defaultCountry={defaultCountry}
            defaultMethod={defaultMethod}
            onConnectStart={() => startConnect(null)}
            onReconnect={connection => startConnect({ id: connection.id, label: connection.label })}
            onDisconnect={disconnect}
            onAddSlot={addSlot}
            onRemoveSlot={removeSlot}
            onBack={back}
            onSubmitNumber={submitNumber}
            onNewCode={newCode}
            onSwitchMethod={switchMethod}
            onDone={() => setScreen(ACCOUNTS)}
            senderRouting={{ view: shownRouting, onOpen: connection => void openRouting(connection), onAdd: addSender, onRouteAgent: routeAgent, onRemove: removeSender, onUnlisted: chooseUnlisted }}
            chatAccess={{ chats, onOpen: openAccess, onChange: (agentId, access) => void changeAccess(agentId, access) }}
        />
    )
}
