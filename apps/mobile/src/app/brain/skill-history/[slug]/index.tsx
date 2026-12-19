import { useLocalSearchParams } from 'expo-router'

import { SkillHistoryScreen } from '@/components/brain/HistoryScreens'

export default function BrainSkillHistory() {
    const { slug } = useLocalSearchParams<{ slug: string }>()
    return <SkillHistoryScreen slug={slug} />
}
