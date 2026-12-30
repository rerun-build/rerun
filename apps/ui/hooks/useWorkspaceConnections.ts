'use client'

import type { AiConnectionsList } from '@/app/api/_services/ai-connection.service'
import { createAiConnectionAction, deleteAiConnectionAction, refreshAiConnectionsAction, setBackupModelsAction, setDefaultModelAction, setRoutesAction, setSpaceRoutesAction, updateAiConnectionAction, updateAiConnectionKeysAction } from '@/app/api/_actions/workspace-connection.actions'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { invalidateLoadedAgentContexts } from '@/hooks/useAgentContext'
import { connectionMethod, trackAiConnectionConnected, trackAiConnectionFailed } from '@/lib/engine/ai-connection-analytics'
import type { BoxBackupModels, BoxConnection, BoxDefault, CreateBoxConnectionInput, UpdateBoxConnectionInput } from '@/lib/engine/types'
import { CONNECTION_TOKEN_KEY, NO_BOX_BACKUPS, NO_BOX_ROUTES, NO_SPACE_ROUTES, rememberCatalogUpdates, withSpaceRoutes, type BoxRoutes, type ModelRoute, type Provider, type SpaceRoutes } from '@rerun/contracts'
import type { AiConnectionSurface } from '@rerun/analytics'
import { track } from '@rerun/analytics/client'
import { useCallback, useEffect, useSyncExternalStore } from 'react'

// The workspace's catalog of AI provider credentials. One fetch for the whole session, shared by
// the AI Providers dialog and by every agent's model picker: an agent no longer owns any of this,
// and neither does a Box.
//
// The list lives in a module-level store rather than in each hook's state, because the two
// surfaces are mounted at the same time: chats stay mounted while the dialog is open, so a
// provider plugged in there has to land in every model picker without a reload.
//
// Mutations update the shared list from the connection the engine echoes back, so a rename or a
// model toggle lands without a second round-trip.

type ConnectionsState = { connections: BoxConnection[]; boxDefault: BoxDefault | null; backups: BoxBackupModels; routes: BoxRoutes; spaceRoutes: SpaceRoutes; opencodeOffered: boolean; customOffered: boolean; grokOffered: boolean; antigravityOffered: boolean; kimiOffered: boolean; azureOffered: boolean; azureSignInOffered: boolean; microsoftOffered: boolean; routingOffered: boolean; boxRoutingOffered: boolean; loaded: boolean }

// A shared constant, since useSyncExternalStore compares snapshots by reference.
const EMPTY: ConnectionsState = { connections: [], boxDefault: null, backups: NO_BOX_BACKUPS, routes: NO_BOX_ROUTES, spaceRoutes: NO_SPACE_ROUTES, opencodeOffered: false, customOffered: false, grokOffered: false, antigravityOffered: false, kimiOffered: false, azureOffered: false, azureSignInOffered: false, microsoftOffered: false, routingOffered: false, boxRoutingOffered: false, loaded: false }

let snapshot: ConnectionsState = EMPTY
const listeners = new Set<() => void>()
let inflight: Promise<void> | null = null

function setState(patch: Partial<ConnectionsState>) {
    snapshot = { ...snapshot, ...patch }
    if (patch.connections) rememberCatalogUpdates(patch.connections)
    for (const listener of listeners) listener()
}

function stateOf(list: AiConnectionsList): ConnectionsState {
    return { connections: list.connections, boxDefault: list.default, backups: list.backups, routes: list.routes, spaceRoutes: list.spaceRoutes, opencodeOffered: list.opencodeOffered, customOffered: list.customOffered, grokOffered: list.grokOffered, antigravityOffered: list.antigravityOffered, kimiOffered: list.kimiOffered, azureOffered: list.azureOffered, azureSignInOffered: list.azureSignInOffered, microsoftOffered: list.microsoftOffered, routingOffered: list.routingOffered, boxRoutingOffered: list.boxRoutingOffered, loaded: true }
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

// The fresh list waits for today's plan usage, so it goes through a route: a Server Action would hold
// every later action of the tab behind it. One the route cannot serve falls back on the plain list.
async function readFreshList(): Promise<AiConnectionsList> {
    const res = await fetch('/api/ai-connections', { cache: 'no-store' }).catch(() => null)
    return res?.ok ? ((await res.json()) as AiConnectionsList) : readBootPart('aiConnections')
}

// Deduped: every mounted picker asks on mount, and they must add up to one request. A `fresh` ask
// (the AI providers panel opening) is never folded into a plain one: it is the read that waits for
// today's plan usage. A list asked for before the one already shown is dropped, so a plain one sent
// first cannot answer last with the older reading.
let lastAsked = 0
let lastLanded = 0

function fetchList({ fresh = false }: { fresh?: boolean } = {}): Promise<void> {
    if (inflight && !fresh) return inflight
    const asked = ++lastAsked
    const task: Promise<void> = (fresh ? readFreshList() : readBootPart('aiConnections'))
        .then(list => {
            if (asked < lastLanded) return
            lastLanded = asked
            setState(stateOf(list))
        })
        .catch(askListAgain)
        .finally(() => {
            if (inflight === task) inflight = null
        })
    inflight = task
    return task
}

// A list already in hand stays; a first one is asked again while a picker or the panel waits for it.
const FAILED_LIST_RETRY_MS = 5_000

function askListAgain() {
    if (snapshot.loaded) return
    setTimeout(() => {
        if (listeners.size && !snapshot.loaded) void fetchList()
    }, FAILED_LIST_RETRY_MS)
}

let refreshing: Promise<void> | null = null

// A reorder is a few clicks in a row, each writing the whole list: they go out one after the other,
// so the last click is the list the engine keeps.
let backupsWrite: Promise<unknown> = Promise.resolve()
// The routes are written a moment after the last change: typing a route's sentence changes them at
// every key, and only the last state is worth a request. The screen shows each change at once.
const ROUTES_WRITE_DELAY_MS = 400
let routesTimer: ReturnType<typeof setTimeout> | undefined
let routesQueued: { next: BoxRoutes; previous: BoxRoutes; settle: Array<(result: Awaited<ReturnType<typeof setRoutesAction>>) => void> } | undefined

function writeQueuedRoutes(): void {
    const queued = routesQueued
    routesQueued = undefined
    if (!queued) return
    void setRoutesAction(queued.next).then(result => {
        if (!result.success && snapshot.routes === queued.next) setState({ routes: queued.previous })
        for (const settle of queued.settle) settle(result)
    })
}

// The same delayed write for each Box, one queue per Box.
type SpaceRoutesResult = Awaited<ReturnType<typeof setSpaceRoutesAction>>
const spaceRoutesQueued = new Map<string, { next: ModelRoute[] | null; previous: ModelRoute[] | null; timer: ReturnType<typeof setTimeout>; settle: Array<(result: SpaceRoutesResult) => void> }>()

function writeQueuedSpaceRoutes(spaceId: string): void {
    const queued = spaceRoutesQueued.get(spaceId)
    spaceRoutesQueued.delete(spaceId)
    if (!queued) return
    void setSpaceRoutesAction(spaceId, queued.next).then(result => {
        if (!result.success && (snapshot.spaceRoutes[spaceId] ?? null) === queued.next) setState({ spaceRoutes: withSpaceRoutes(snapshot.spaceRoutes, spaceId, queued.previous) })
        for (const settle of queued.settle) settle(result)
    })
}

// A plan's limits move with every run, and the engine reads them as the run ends: a chat calls
// this when one finishes so the rings of its model pill follow. A read that fails leaves the list
// in place: an engine that just went away must not turn every picker into "Set up a model". A
// first load still in flight is waited for rather than reused, since it predates the run.
export function refreshWorkspaceConnections(): Promise<void> {
    if (refreshing) return refreshing
    refreshing = (async () => {
        if (inflight) await inflight
        const list = await refreshAiConnectionsAction()
        if (list) setState(stateOf(list))
    })().finally(() => {
        refreshing = null
    })
    return refreshing
}

// `revalidate` is for the screen that manages the connections: it serves what the store holds and
// asks again on every mount, so the dialog reopened later shows its providers at once and then
// catches up. A model picker mounts with every tab and every composer swap, so it only asks when
// nothing is loaded yet; the mutations below keep the store current from there.
export function useWorkspaceConnections({ revalidate = false }: { revalidate?: boolean } = {}) {
    const state = useSyncExternalStore(
        subscribe,
        () => snapshot,
        () => EMPTY
    )

    useEffect(() => {
        if (revalidate || !snapshot.loaded) void fetchList({ fresh: revalidate })
    }, [revalidate])

    const refresh = useCallback(() => fetchList(), [])

    // The engine re-resolves every agent against the connections it now holds, so each chat already
    // open re-reads the model it runs on rather than keeping the one it loaded with.
    const refreshAndReresolve = useCallback(async () => {
        await fetchList()
        invalidateLoadedAgentContexts()
    }, [])

    // The engine adopts the first connection plugged in as the default, and the created connection
    // it echoes back says nothing about which model it landed on: only a refetch does. The agents
    // re-read whatever the default did: one pinned by provider alone ran on the Rerun connection
    // until a connection of that provider existed, and this may be it.
    const create = useCallback(
        async (params: CreateBoxConnectionInput, surface: AiConnectionSurface) => {
            const hadDefault = snapshot.boxDefault !== null
            const keys = params.keys ?? {}
            const result = await createAiConnectionAction(params)
            if (result.success) {
                trackAiConnectionConnected(params.provider, keys, surface)
                setState({ connections: [...snapshot.connections, result.connection] })
                if (!hadDefault) await refresh()
                invalidateLoadedAgentContexts()
            } else {
                trackAiConnectionFailed(params.provider, connectionMethod(params.provider, keys), surface, 'rejected', result.error)
            }
            return result
        },
        [refresh]
    )

    const update = useCallback(
        async (id: string, patch: UpdateBoxConnectionInput) => {
            const result = await updateAiConnectionAction(id, patch)
            if (!result.success) return result
            const wasDefault = snapshot.boxDefault?.connectionId === id
            setState({ connections: snapshot.connections.map(c => (c.id === id ? result.connection : c)) })
            // Switching a model off can move the default server side, and only a refetch knows
            // where it landed.
            if (wasDefault) await refreshAndReresolve()
            return result
        },
        [refreshAndReresolve]
    )

    // Credentials never come back from the engine, so there is nothing to merge locally beyond the
    // `connected` flag — which only a refetch can tell us about.
    const updateKeys = useCallback(
        async (id: string, body: { set?: Record<string, string>; remove?: string[] }, surface: AiConnectionSurface) => {
            const provider = snapshot.connections.find(c => c.id === id)?.provider
            const result = await updateAiConnectionKeysAction(id, body)
            // A header of a custom endpoint is no new credential.
            if (provider && body.set && CONNECTION_TOKEN_KEY[provider] in body.set) {
                if (result.success) trackAiConnectionConnected(provider, body.set, surface)
                else trackAiConnectionFailed(provider, connectionMethod(provider, body.set), surface, 'rejected', result.error)
            }
            if (result.success) await refreshAndReresolve()
            return result
        },
        [refreshAndReresolve]
    )

    // A sign-in the hub stored itself (Grok): nothing to send, only the list to read again, since the
    // engine may have adopted it as the default and every agent re-reads what it runs on.
    const signedIn = useCallback(
        async (connectionId: string, provider: Provider, surface: AiConnectionSurface): Promise<BoxConnection | null> => {
            trackAiConnectionConnected(provider, {}, surface)
            await refreshAndReresolve()
            return snapshot.connections.find(connection => connection.id === connectionId) ?? null
        },
        [refreshAndReresolve]
    )

    // Refetches rather than only dropping the row: the engine releases every agent and automation
    // that named the connection, and clears the default when this was the one holding it.
    const remove = useCallback(
        async (id: string) => {
            const provider = snapshot.connections.find(c => c.id === id)?.provider
            const result = await deleteAiConnectionAction(id)
            if (result.success) {
                if (provider) track('ai_connection_disconnected', { provider })
                setState({ connections: snapshot.connections.filter(c => c.id !== id) })
                await refreshAndReresolve()
            }
            return result
        },
        [refreshAndReresolve]
    )

    // Optimistic: the engine echoes nothing back, and a star that waits for a round-trip to fill
    // reads as a click that did not land.
    const setDefault = useCallback(async (pick: BoxDefault | null) => {
        const previous = snapshot.boxDefault
        setState({ boxDefault: pick })
        const result = await setDefaultModelAction(pick)
        if (result.success) invalidateLoadedAgentContexts()
        else setState({ boxDefault: previous })
        return result
    }, [])

    // Optimistic too: a reorder that waits for the round-trip makes the rows jump back and forth.
    const setBackups = useCallback(async (next: BoxBackupModels) => {
        const previous = snapshot.backups
        setState({ backups: next })
        const write = backupsWrite.then(() => setBackupModelsAction(next))
        backupsWrite = write.catch(() => {})
        const result = await write
        if (!result.success && snapshot.backups === next) setState({ backups: previous })
        return result
    }, [])

    // Optimistic as well, and written once the changes stop (see ROUTES_WRITE_DELAY_MS). A failed write
    // puts back the routes as they were before the first change it carried.
    const setRoutes = useCallback((next: BoxRoutes) => {
        const previous = routesQueued?.previous ?? snapshot.routes
        setState({ routes: next })
        clearTimeout(routesTimer)
        return new Promise<Awaited<ReturnType<typeof setRoutesAction>>>(settle => {
            routesQueued = { next, previous, settle: [...(routesQueued?.settle ?? []), settle] }
            routesTimer = setTimeout(writeQueuedRoutes, ROUTES_WRITE_DELAY_MS)
        })
    }, [])

    // Null sends the Box back to the workspace's routes. Optimistic and delayed like the workspace's.
    const setSpaceRoutes = useCallback((spaceId: string, next: ModelRoute[] | null) => {
        const queued = spaceRoutesQueued.get(spaceId)
        const previous = queued ? queued.previous : (snapshot.spaceRoutes[spaceId] ?? null)
        setState({ spaceRoutes: withSpaceRoutes(snapshot.spaceRoutes, spaceId, next) })
        clearTimeout(queued?.timer)
        return new Promise<SpaceRoutesResult>(settle => {
            spaceRoutesQueued.set(spaceId, { next, previous, timer: setTimeout(() => writeQueuedSpaceRoutes(spaceId), ROUTES_WRITE_DELAY_MS), settle: [...(queued?.settle ?? []), settle] })
        })
    }, [])

    return { connections: state.connections, boxDefault: state.boxDefault, backups: state.backups, setBackups, routes: state.routes, setRoutes, spaceRoutes: state.spaceRoutes, setSpaceRoutes, boxRoutingOffered: state.boxRoutingOffered, routingOffered: state.routingOffered, opencodeOffered: state.opencodeOffered, customOffered: state.customOffered, grokOffered: state.grokOffered, antigravityOffered: state.antigravityOffered, kimiOffered: state.kimiOffered, azureOffered: state.azureOffered, azureSignInOffered: state.azureSignInOffered, microsoftOffered: state.microsoftOffered, loading: !state.loaded, refresh, create, update, updateKeys, signedIn, remove, setDefault }
}
