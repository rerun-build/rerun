'use client'

import { useMemo, type ReactNode } from 'react'

import { readFirstName } from '@/lib/naming/first-name'
import { useBoardStore } from '@/stores/board.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useShortcutsOff } from './useShortcutsOff'
import { useWelcomeStage } from './useWelcomeStage'
import { WelcomeBack } from './WelcomeBack'

// The app, with the welcome over it while the workspace wakes: out of reach until then, settings included.
export function WelcomeBackFrame({ children }: { children: ReactNode }) {
    const { session } = useSession()
    const stage = useWelcomeStage()
    useShortcutsOff(stage !== null)
    const agents = useBoardStore(state => state.agents)
    const coworkers = useMemo(() => agents.filter(agent => agent.kind !== 'foreman'), [agents])
    return (
        <>
            {children}
            <WelcomeBack stage={stage} firstName={readFirstName(session?.user.user_metadata) || null} coworkers={coworkers} />
        </>
    )
}
