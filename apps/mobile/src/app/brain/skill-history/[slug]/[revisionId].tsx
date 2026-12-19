import { useLocalSearchParams } from 'expo-router'

import { SkillVersionScreen } from '@/components/brain/HistoryScreens'

export default function BrainSkillVersion() {
    const { slug, revisionId } = useLocalSearchParams<{ slug: string; revisionId: string }>()
    return <SkillVersionScreen slug={slug} revisionId={revisionId} />
}
