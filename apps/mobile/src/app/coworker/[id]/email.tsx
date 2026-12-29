import { useLocalSearchParams } from 'expo-router'

import { CoworkerEmailSheet } from '@/components/coworker/CoworkerEmailSheet'

export default function CoworkerEmailRoute() {
    const { id } = useLocalSearchParams<{ id: string }>()
    return <CoworkerEmailSheet agentId={id} />
}
