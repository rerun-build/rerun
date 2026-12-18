import { useLocalSearchParams } from 'expo-router'

import { HistoryScreen } from '@/components/brain/HistoryScreens'

export default function BrainPageHistory() {
    const { slug } = useLocalSearchParams<{ slug: string }>()
    return <HistoryScreen slug={slug} />
}
