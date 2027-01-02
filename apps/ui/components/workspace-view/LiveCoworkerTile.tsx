'use client'

import type { ThreadActivity } from '@rerun/contracts'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react'

import { CoworkerTile } from '@/components/workspace-view/CoworkerTile'
import { useActivityPoll } from '@/hooks/useActivityPoll'
import { readBootPart } from '@/lib/boot/read-boot-part'

type Activities = {
    activities: ReadonlyMap<string, ThreadActivity>
    // A tile at work asks for the activities for as long as it shows.
    watch: () => () => void
}

const ActivitiesContext = createContext<Activities | null>(null)

const readTeam = async () => (await readBootPart('teamActivity')).activities.map(({ agentId, doing }) => ({ id: agentId, doing }))

/**
 * Around a list of coworkers: what each of them does right now, in one read for the whole list. Nothing is
 * read while none of its tiles on screen is at work: a folded Box has no tile. `onScreen` is off while something covers the list.
 */
export function CoworkerActivities({ onScreen, children }: { onScreen: boolean; children: ReactNode }) {
    const [watching, setWatching] = useState(0)
    const watch = useCallback(() => {
        setWatching(count => count + 1)
        return () => setWatching(count => count - 1)
    }, [])
    const activities = useActivityPoll(onScreen && watching > 0 ? readTeam : null)
    const value = useMemo(() => ({ activities, watch }), [activities, watch])
    return <ActivitiesContext.Provider value={value}>{children}</ActivitiesContext.Provider>
}

type LiveCoworkerTileProps = Omit<ComponentProps<typeof CoworkerTile>, 'activity'> & {
    // Its row in the database, for the Chief of Staff, whom the app calls by its name.
    rowId?: string | null
}

/** A coworker's tile that says what it is doing right now while it works. */
export function LiveCoworkerTile({ rowId, ...tile }: LiveCoworkerTileProps) {
    const { agent, machine } = tile
    const list = useContext(ActivitiesContext)
    const watch = list?.watch
    const working = agent.status === 'working' && !agent.disabledAt && !machine
    useEffect(() => (working ? watch?.() : undefined), [working, watch])
    return <CoworkerTile {...tile} activity={working ? list?.activities.get(rowId ?? agent.id) : undefined} />
}
