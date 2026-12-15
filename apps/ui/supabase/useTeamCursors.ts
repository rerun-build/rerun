'use client'

import { useMemberDirectory } from '@/hooks/useMemberProfiles'
import { type CursorPayload, cursorFromPayload, leavingUserId, placeCursor, type TeamCursor, type TimedCursor } from '@/lib/board/team-cursor'
import { createChannelRecovery } from '@/supabase/channel-recovery'
import { createClient } from '@/supabase/client'
import { useSession } from '@/supabase/session/SessionProvider'
import { REALTIME_CHANNEL_STATES, type RealtimeChannel } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

export type { TeamCursor } from '@/lib/board/team-cursor'

const STALE_MS = 5000
const THROTTLE_MS = 100

// The cursors live outside React's state: each message used to render the whole board again, up to
// ten times a second per teammate. Only the layer that draws them reads this, once per frame.
export type CursorStore = { get: () => TeamCursor[]; subscribe: (listener: () => void) => () => void }

function createCursorStore(): CursorStore & { set: (cursors: TeamCursor[]) => void } {
    let cursors: TeamCursor[] = []
    const listeners = new Set<() => void>()
    return {
        get: () => cursors,
        subscribe: listener => {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        set: next => {
            cursors = next
            for (const listener of listeners) listener()
        },
    }
}

const NO_CURSORS: TeamCursor[] = []

export function useCursors(store: CursorStore): TeamCursor[] {
    return useSyncExternalStore(store.subscribe, store.get, () => NO_CURSORS)
}

export function useTeamCursors(workspaceId: number | undefined) {
    const { session, organizationStaff } = useSession()
    const userId = session?.user?.id
    // Until this tab knows its user is a member, it watches and shows nobody: the team of the
    // organization that runs the workspace is never seen on it. The policies of the channel refuse
    // what they would send anyway.
    const visible = organizationStaff === false
    const channelKey = workspaceId === undefined ? undefined : `cursors:${workspaceId}`

    const memberOf = useMemberDirectory(workspaceId)
    const memberOfRef = useRef(memberOf)
    useEffect(() => {
        memberOfRef.current = memberOf
    })

    const [store] = useState(createCursorStore)
    const cursorsRef = useRef<Map<string, TimedCursor>>(new Map())
    const frameRef = useRef(0)
    const channelRef = useRef<RealtimeChannel | null>(null)
    const lastSentRef = useRef(0)
    const visibleRef = useRef(visible)
    useEffect(() => {
        visibleRef.current = visible
        const channel = channelRef.current
        if (visible && userId && channel?.state === REALTIME_CHANNEL_STATES.joined) void channel.track({ userId })
    }, [visible, userId])

    const flush = useCallback(() => {
        if (frameRef.current) return
        frameRef.current = requestAnimationFrame(() => {
            frameRef.current = 0
            store.set(Array.from(cursorsRef.current.values()))
        })
    }, [store])

    useEffect(() => {
        if (!channelKey || !userId) return

        const supabase = createClient()
        const cursorsMap = cursorsRef.current
        let disposed = false
        let channel: RealtimeChannel | null = null
        // A channel closed by the server (expired token, awakened tab) is never rejoined by
        // realtime-js: without a replacement, the cursors stay dead until reload.
        const recovery = createChannelRecovery(() => {
            if (!disposed) void setup()
        })

        // The topic is a shared broadcast room, so it cannot be made unique. The browser client
        // being a singleton, a quick remount can land on the previous channel still joined
        // (removeChannel is asynchronous) and its `.on()` calls throw: wait for the teardown of the
        // same-named channel before creating a new one.
        const setup = async () => {
            const stale = supabase.getChannels().find(c => c.topic === `realtime:${channelKey}`)
            if (stale) await supabase.removeChannel(stale)
            if (disposed) return

            // Private: Realtime checks the policies on `realtime.messages` with the user's JWT, so
            // only a member of the workspace joins or sends on it.
            const created = supabase.channel(channelKey, {
                config: { private: true, broadcast: { self: false }, presence: { key: userId } },
            })
            channel = created
            channelRef.current = created

            created.on('broadcast', { event: 'cursor' }, ({ payload }) => {
                const cursor = cursorFromPayload(payload, memberOfRef.current)
                if (!cursor || cursor.userId === userId) return
                if (placeCursor(cursorsMap, cursor, performance.now())) flush()
            })

            const drop = (id: string | null | undefined) => {
                if (id && cursorsMap.delete(id)) flush()
            }
            created.on('broadcast', { event: 'cursor-leave' }, ({ payload }) => drop(leavingUserId(payload)))
            created.on('presence', { event: 'leave' }, ({ key }) => drop(key))

            recovery.watch(created)
            created.subscribe(status => {
                if (disposed) return
                if (status === 'SUBSCRIBED' && visibleRef.current) created.track({ userId })
                recovery.onStatus(created, status)
            })
        }
        void setup()

        const prune = setInterval(() => {
            const now = performance.now()
            let changed = false
            for (const [id, c] of cursorsMap) {
                if (now - c.ts > STALE_MS) {
                    cursorsMap.delete(id)
                    changed = true
                }
            }
            if (changed) flush()
        }, 1000)

        return () => {
            disposed = true
            recovery.dispose()
            clearInterval(prune)
            cancelAnimationFrame(frameRef.current)
            frameRef.current = 0
            cursorsMap.clear()
            store.set([])
            channelRef.current = null
            if (channel) supabase.removeChannel(channel)
        }
    }, [channelKey, userId, flush, store])

    const onPointerWorldMove = useCallback(
        (world: { x: number; y: number } | null) => {
            const channel = channelRef.current
            // Outside a joined channel, realtime-js falls back on an HTTP POST on every call, up to
            // 10 requests per second during a pan. A lost cursor does not matter.
            if (!visible || !channel || channel.state !== REALTIME_CHANNEL_STATES.joined || !userId) return

            if (!world) {
                channel.send({ type: 'broadcast', event: 'cursor-leave', payload: { userId } })
                return
            }

            const now = performance.now()
            if (now - lastSentRef.current < THROTTLE_MS) return
            lastSentRef.current = now
            channel.send({ type: 'broadcast', event: 'cursor', payload: { userId, x: world.x, y: world.y } satisfies CursorPayload })
        },
        [userId, visible]
    )

    return { cursors: store as CursorStore, onPointerWorldMove }
}
