import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import * as Notifications from 'expo-notifications'
import { router, useNavigationContainerRef, type Href } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useAuth } from '@/auth/AuthProvider'

import { answersInPlace } from './categories'
import { pushDataOf } from './push'
import { forgetShortcut, usePendingShortcut } from './shortcut-link'

// A mention's push carries the message it was made in, which the conversation opens on.
function hrefOf(agentId: string, conversationId: string | null, messageId: string | null): Href {
    if (agentId === FOREMAN_AGENT_ID) return { pathname: '/chat/[id]', params: { id: conversationId ?? 'last' } }
    return { pathname: '/chat/[id]', params: { id: conversationId ?? 'new', to: agentId, ...(conversationId && messageId && { message: messageId }) } }
}

// What a tapped push opens: its conversation, or the inbox for a message of the team, which waits there.
// A notice of the workspace opens the app and nothing more.
function pushHrefOf(kind: string | null, agentId: string | null, conversationId: string | null, messageId: string | null): Href | null {
    if (kind === 'system') return '/inbox'
    return agentId === null ? null : hrefOf(agentId, conversationId, messageId)
}

type Target = { id: string; workspaceId: number | null; href: Href }

// The phone moves to the target's workspace first; its conversation is handed to `OpenPushTarget` only
// once that workspace is the active one, as the hub answers for no other. A target that names no
// workspace opens where the phone is. Handled: opened, or given up on, as a switch the hub refused must
// not open it later, when the person moves to that workspace on their own.
function useTargetInItsWorkspace(target: Target | null, onHandled: (id: string) => void): { href: Href | null; opened: () => void } {
    const { me, switchWorkspace } = useAuth()
    const activeWorkspaceId = me?.workspace.id ?? null
    const switchedFor = useRef<string | null>(null)

    const id = target?.id ?? null
    const targetWorkspaceId = target?.workspaceId ?? null
    const pending = target !== null && activeWorkspaceId !== null
    const elsewhere = pending && targetWorkspaceId !== null && targetWorkspaceId !== activeWorkspaceId ? targetWorkspaceId : null

    useEffect(() => {
        if (elsewhere === null || id === null || switchedFor.current === id) return
        switchedFor.current = id
        switchWorkspace(elsewhere).catch(error => {
            console.warn('[push] switching to the workspace of a push or a shortcut failed', error)
            onHandled(id)
        })
    }, [elsewhere, id, switchWorkspace, onHandled])

    const opened = useCallback(() => {
        if (id !== null) onHandled(id)
    }, [id, onHandled])
    return { href: pending && elsewhere === null ? target.href : null, opened }
}

// A tap on a push, whether the app was running or launched by it, read whatever screen is up: a
// workspace with no plan has no Stack to open a conversation in, yet its pushes from another workspace
// still have to land.
export function usePushTarget() {
    const last = Notifications.useLastNotificationResponse()
    // Approve, Deny and a reply typed under the push are answered where they are: nothing opens.
    const response = last && !answersInPlace(last) ? last : null
    const [handledId, setHandledId] = useState<string | null>(null)

    const identifier = response?.notification.request.identifier ?? null
    const data = response ? pushDataOf(response.notification) : null
    const kind = data?.kind ?? null
    const agentId = data?.agentId ?? null
    const conversationId = data?.conversationId ?? null
    const workspaceId = data?.workspaceId ?? null
    const messageId = data?.messageId ?? null
    const target = useMemo(() => {
        if (identifier === null || identifier === handledId) return null
        const href = pushHrefOf(kind, agentId, conversationId, messageId)
        return href ? { id: identifier, workspaceId, href } : null
    }, [identifier, handledId, kind, agentId, workspaceId, conversationId, messageId])
    return useTargetInItsWorkspace(target, setHandledId)
}

// A tap on a coworker's shortcut, which lands as a push does.
export function useShortcutTarget() {
    return useTargetInItsWorkspace(usePendingShortcut(), forgetShortcut)
}

// The Home and its tabs, the first screen of the app's Stack.
const HOME_ROUTE = '(tabs)'

type StackState = { key: string; index: number; routes: { name: string; state?: unknown }[] }

// The app's Stack, under the router's root slot: the one that holds the Home and presents every sheet.
// A sheet's own Stack (Settings, AI providers) sits further down the active route.
function appStack(root: StackState | undefined): StackState | undefined {
    for (let state = root; state; state = state.routes[state.index]?.state as StackState | undefined) {
        if (state.routes.some(route => route.name === HOME_ROUTE)) return state
    }
    return undefined
}

// A call hangs up once its screen closes: the conversation opens above it instead.
const KEPT_UNDER_A_PUSH = new Set([HOME_ROUTE, 'call/[id]'])

type NavigationRef = ReturnType<typeof useNavigationContainerRef>

// Closes what is open above the Home (or the call under it), from the app's Stack itself: a
// conversation pushed above a sheet opens inside it, its header pushed down by the sheet's top. Nothing
// to close where the app shows no Stack (onboarding, no plan).
export function backToHome(navigation: NavigationRef) {
    const stack = appStack(navigation.getRootState() as StackState | undefined)
    const kept = stack ? stack.routes.findLastIndex(route => KEPT_UNDER_A_PUSH.has(route.name)) : -1
    if (stack && kept >= 0 && stack.index > kept) navigation.dispatch({ type: 'POP', payload: { count: stack.index - kept }, target: stack.key })
}

// Mounted with the Stack, which a conversation needs to be pushed onto. What is open above the Home goes
// first.
export function OpenPushTarget({ href, onOpened }: { href: Href | null; onOpened: () => void }) {
    const navigation = useNavigationContainerRef()
    useEffect(() => {
        if (!href) return
        const timer = setTimeout(() => {
            backToHome(navigation)
            router.push(href)
            onOpened()
        }, 0)
        return () => clearTimeout(timer)
    }, [href, onOpened, navigation])
    return null
}
