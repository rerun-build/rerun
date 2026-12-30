import { firstNameOf, FOREMAN_AGENT_ID, type WelcomeStage } from '@rerun/contracts'
import { useEffect } from 'react'
import { Keyboard } from 'react-native'

import { useAuth } from '@/auth/AuthProvider'
import { AppOverlay } from '@/components/ui/AppOverlay'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'

import { WelcomeBackScreen } from './WelcomeBackScreen'

export function WelcomeBackHost({ stage }: { stage: WelcomeStage }) {
    const { me } = useAuth()
    const coworkers = useWorkspaceAgents()?.filter(agent => agent.id !== FOREMAN_AGENT_ID) ?? []
    useKeyboardAway()
    return (
        <AppOverlay>
            <WelcomeBackScreen stage={stage} firstName={firstNameOf(me?.user.name ?? '') || null} coworkers={coworkers} />
        </AppOverlay>
    )
}

// iOS keeps the keyboard over every window, and a composer under the welcome may take the focus late.
function useKeyboardAway() {
    useEffect(() => {
        Keyboard.dismiss()
        const subscription = Keyboard.addListener('keyboardDidShow', () => Keyboard.dismiss())
        return () => subscription.remove()
    }, [])
}
