import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { router, useNavigation } from 'expo-router'
import { useCallback } from 'react'

import * as Haptics from '@/lib/haptics'

import { GENERAL_PAGE_ID, generalHref, LAST_CONVERSATION } from '../conversation-pages'

export const NEW_THREAD = 'new'

// A param the General carries when it takes a thread's place: the stack then plays it as a back.
export const RETURNING = 'returning'

type StackRoute = { name: string; params?: object }

const routeParams = (route: StackRoute) => (route.params ?? {}) as { id?: string; to?: string }

export function opensGeneral(id: string | null, knownGeneralId: string | null): boolean {
    return id === GENERAL_PAGE_ID || id === LAST_CONVERSATION || (id !== null && id === knownGeneralId)
}

export function threadHref(agentId: string, id: string) {
    return { pathname: '/chat/[id]' as const, params: agentId === FOREMAN_AGENT_ID ? { id } : { id, to: agentId } }
}

function generalOf(agentId: string, generalId: string | null) {
    return agentId === FOREMAN_AGENT_ID ? { pathname: '/chat/[id]' as const, params: { id: GENERAL_PAGE_ID } } : generalHref(agentId, generalId)
}

/**
 * Where Back takes a thread: down to its General when that is the screen under it, or to the General
 * put in the thread's place when the thread was opened from elsewhere (a notification, the inbox, the
 * search), so a thread never leads back anywhere but its own General.
 */
export function threadBackTarget(below: StackRoute | undefined, agentId: string, generalId: string | null): 'back' | 'replace' {
    if (below?.name !== 'chat/[id]') return 'replace'
    const { id, to } = routeParams(below)
    const sameCoworker = (to ?? FOREMAN_AGENT_ID) === agentId
    return sameCoworker && opensGeneral(id ?? null, generalId) ? 'back' : 'replace'
}

export function useThreadNavigation(agentId: string, generalId: string | null) {
    const navigation = useNavigation()

    const backToGeneral = useCallback(() => {
        const state = navigation.getState()
        const below = state ? (state.routes[state.index - 1] as StackRoute | undefined) : undefined
        if (threadBackTarget(below, agentId, generalId) === 'back') {
            router.back()
            return
        }
        const general = generalOf(agentId, generalId)
        router.replace({ ...general, params: { ...general.params, [RETURNING]: '1' } })
    }, [navigation, agentId, generalId])

    // General is never pushed over a thread: a link back to it (Forked from) goes back down instead.
    const openThread = useCallback(
        (id: string) => {
            if (id === generalId) return backToGeneral()
            Haptics.selectionAsync()
            router.push(threadHref(agentId, id))
        },
        [agentId, generalId, backToGeneral]
    )

    return { openThread, backToGeneral }
}
