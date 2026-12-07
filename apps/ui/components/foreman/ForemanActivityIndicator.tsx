'use client'

import { Orb } from '@/components/foreman/Orb'
import { LOADER_ORB_SIZE } from '@/components/foreman/constants'
import { foremanOrbState, selectForemanOpen, useForemanStore } from '@/stores/foreman.store'

/**
 * What spins while a turn plays out. The Foreman does not put three dots where it has a buddy: the
 * buddy thinks then speaks, at the exact spot where the answer will be written. Frozen when the
 * column is folded, since the turn can carry on after it was closed.
 */
export function ForemanActivityIndicator() {
    const open = useForemanStore(selectForemanOpen)
    const activity = useForemanStore(state => state.activity)

    return <Orb size={LOADER_ORB_SIZE} state={foremanOrbState({ open, activity })} paused={!open} facing="right" className="shrink-0" />
}
