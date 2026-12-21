import { useLocalSearchParams, useNavigation } from 'expo-router'
import { Tabs } from 'expo-router/js-tabs'

import { CoworkerProfileProvider } from '@/components/coworker/profile/CoworkerProfileProvider'

// A coworker's card: its sections are tabs drawn under the card's top by each page (ProfileTabs), so the
// navigator shows no bar of its own (RER-1525). `/coworker/<id>` opens on Apps, `/coworker/<id>/routines`
// on its tab. No fade between tabs: iOS draws no glass (the avatar's disc) in a view faded in from 0.
export default function CoworkerCardLayout() {
    const { id: agentId, name, from } = useLocalSearchParams<{ id: string; name?: string; from?: 'chat' }>()
    const navigation = useNavigation()
    return (
        <CoworkerProfileProvider agentId={agentId} nameParam={name} from={from} onBack={() => navigation.goBack()}>
            <Tabs tabBar={() => null} screenOptions={{ headerShown: false }}>
                <Tabs.Screen name="index" />
                <Tabs.Screen name="routines" />
                <Tabs.Screen name="files" />
                <Tabs.Screen name="computer" />
                <Tabs.Screen name="settings" />
            </Tabs>
        </CoworkerProfileProvider>
    )
}
