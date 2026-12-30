'use client'

import { useMemo, useRef, useState } from 'react'

import { addSenderRouteAction, removeSenderRouteAction, setChatAccessAction, setSenderRouteAgentAction, setUnlistedRouteAction } from '@/app/api/_actions/apps.actions'
import type { SenderRoute, SenderRoutingView, UnlistedRoute } from '@/app/api/_services/sender-routes.service'
import type { NewSender } from '@/components/apps/WhatsappRoutingScreen'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { readsChat, type WhatsappChatAccess } from '@/lib/apps/whatsapp/chat-access'
import type { WhatsappChat } from '@/lib/apps/whatsapp/inbox'
import { readBootPartFor } from '@/lib/boot/read-boot-part'

type RoutingResult = Awaited<ReturnType<typeof addSenderRouteAction>>

// Without a code: the hub did not answer, and the screen says so in general terms.
const unread = (): Refusal & { ok: false } => ({ ok: false })
const readRouting = (id: string) => readBootPartFor('whatsappRouting', id).catch(unread)

/** Who answers on a WhatsApp number and what each coworker reads on it, read when it opens and saved click by click. */
export function useWhatsappRouting({ setPending, setError }: { setPending: (key: string | null) => void; setError: (error: string | null) => void }) {
    const errorText = useErrorText()
    const [connectionId, setConnectionId] = useState<string | null>(null)
    const [routing, setRouting] = useState<SenderRoutingView | null>(null)
    const [chats, setChats] = useState<WhatsappChat[] | null>(null)
    const [accessDrafts, setAccessDrafts] = useState<Record<string, WhatsappChatAccess>>({})
    // The number on screen, for an answer that lands once another one was opened.
    const shown = useRef<string | null>(null)
    // The last access sent for each coworker, read when an answer lands, and the saves one after
    // the other, so the database ends on the last click.
    const lastSentAccess = useRef<Record<string, WhatsappChatAccess>>({})
    const accessSaves = useRef<Promise<unknown>>(Promise.resolve())
    const view = useMemo(() => (routing && Object.keys(accessDrafts).length ? { ...routing, access: { ...routing.access, ...accessDrafts } } : routing), [routing, accessDrafts])

    const reset = () => {
        shown.current = null
        setConnectionId(null)
        setRouting(null)
        setChats(null)
        setAccessDrafts({})
        lastSentAccess.current = {}
    }

    const loadChats = async (id: string) => {
        const result = await readBootPartFor('whatsappChats', id).catch(unread)
        if (shown.current !== id) return
        if (result.ok) return setChats(result.value)
        setChats([])
        setError(errorText(result))
    }

    const open = async (id: string) => {
        reset()
        shown.current = id
        setConnectionId(id)
        setError(null)
        void loadChats(id)
        const result = await readRouting(id)
        if (shown.current !== id) return
        if (result.ok) setRouting(result.value)
        else setError(errorText(result))
    }

    // Every click sends the whole access: the latest one stays shown until its own answer, so the
    // answer of an earlier click never takes a later one back. A chat no coworker read came without
    // its last words: shown to one now, they are fetched.
    const changeAccess = async (agentId: string, access: WhatsappChatAccess) => {
        const id = connectionId
        if (!id) return
        setError(null)
        lastSentAccess.current[agentId] = access
        setAccessDrafts(current => ({ ...current, [agentId]: access }))
        const save = accessSaves.current.then(() => setChatAccessAction(id, agentId, access))
        accessSaves.current = save.catch(() => null)
        const result = await save
        if (shown.current !== id || lastSentAccess.current[agentId] !== access) return
        delete lastSentAccess.current[agentId]
        setAccessDrafts(current => Object.fromEntries(Object.entries(current).filter(([other]) => other !== agentId)))
        if (!result.ok) {
            setError(errorText(result))
            const fresh = await readRouting(id)
            if (fresh.ok && shown.current === id) setRouting(fresh.value)
            return
        }
        setRouting(result.value)
        if (chats?.some(chat => chat.last?.masked && readsChat(access, chat.id))) void loadChats(id)
    }

    // Shown as picked straight away, then as the server saved it, or back as it was.
    const save = async (key: string, optimistic: ((current: SenderRoutingView) => SenderRoutingView) | null, call: () => Promise<RoutingResult>): Promise<boolean> => {
        const id = connectionId
        const before = routing
        setPending(key)
        setError(null)
        if (optimistic) setRouting(current => (current ? optimistic(current) : current))
        const result = await call()
        setPending(null)
        if (shown.current !== id) return result.ok
        setRouting(result.ok ? result.value : before)
        if (!result.ok) setError(errorText(result))
        return result.ok
    }

    return {
        view,
        chats,
        open,
        reset,
        changeAccess: (agentId: string, access: WhatsappChatAccess) => void changeAccess(agentId, access),
        addSender: (sender: NewSender) => (connectionId ? save('add', null, () => addSenderRouteAction(connectionId, sender)) : Promise.resolve(false)),
        routeAgent: (route: SenderRoute, agentId: string) =>
            void save(route.id, current => ({ ...current, senders: current.senders.map(other => (other.id === route.id ? { ...other, agentId } : other)) }), () => setSenderRouteAgentAction(route.id, agentId)),
        removeSender: (route: SenderRoute) => void save(route.id, current => ({ ...current, senders: current.senders.filter(other => other.id !== route.id) }), () => removeSenderRouteAction(route.id)),
        chooseUnlisted: (unlisted: UnlistedRoute) => {
            if (connectionId) void save('unlisted', current => ({ ...current, unlisted }), () => setUnlistedRouteAction(connectionId, unlisted))
        },
    }
}
