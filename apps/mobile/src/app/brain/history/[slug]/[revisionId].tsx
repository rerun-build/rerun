import { useLocalSearchParams } from 'expo-router'

import { VersionScreen } from '@/components/brain/HistoryScreens'

export default function BrainPageVersion() {
    const { slug, revisionId } = useLocalSearchParams<{ slug: string; revisionId: string }>()
    return <VersionScreen slug={slug} revisionId={revisionId} />
}
